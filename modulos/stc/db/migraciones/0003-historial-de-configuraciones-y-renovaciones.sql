-- Historial del sistema conectado de cada línea y de sus instrumentos (REQ-STC-002, T1-93). Contrato 5.2.1 inc. 7 y
-- 7.7.2: cada línea opera con el sistema elegido y sus licencias vigentes. Con una sola fila por línea editada en el
-- lugar, cargar la renovación de la licencia antes de que venza la actual (o un cambio de sistema que rige más
-- adelante) reemplazaba lo vigente y trababa el arranque. Ahora:
--
-- - `sistemas_conectados` guarda cada configuración de la línea con la fecha desde la que rige: un cambio de sistema
--   con `rige_desde` futuro es una fila nueva y no reemplaza a la actual hasta esa fecha. Una por empresa, línea y fecha.
-- - `renovaciones` guarda cada licencia o contrato que se carga después del alta, con su vigencia: el vigente queda
--   intacto y el que rige a cada fecha se elige por vigencia (`dominio/arranque.ts`). El del alta sigue en las columnas
--   `instrumento_*` de la configuración.
--
-- Contrato 24.3.3: además de no borrarse, un registro no cambia su id, quién y cuándo lo registró ni hasta cuándo se
-- conserva (`stc.constancia_inmutable()`).

alter table sistemas_conectados drop constraint un_sistema_por_linea;
alter table sistemas_conectados add constraint una_configuracion_por_fecha unique (empresa_id, linea, rige_desde);
create index sistemas_conectados_por_alcance on sistemas_conectados (empresa_id, linea);
-- Para que la renovación lleve la misma empresa y línea que su sistema (y lo siga si se corrige la línea).
alter table sistemas_conectados add constraint sistema_con_su_alcance unique (id, empresa_id, linea);

create table renovaciones (
  id text primary key check (id ~ '^ren_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea in ('belgrano', 'san-martin', 'urquiza')),
  sistema_id text not null,
  tipo text not null check (tipo in ('licencia', 'contrato')),
  referencia text not null check (btrim(referencia) <> '' and length(referencia) <= 200),
  vigente_desde date not null,
  vence_el date not null,
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint vigencia_valida check (vence_el > vigente_desde),
  constraint renovacion_del_sistema foreign key (sistema_id, empresa_id, linea)
    references sistemas_conectados (id, empresa_id, linea) on update cascade,
  -- La clave de los avisos es (sistema, referencia, vencimiento): no se repite.
  constraint una_renovacion_por_instrumento unique (sistema_id, referencia, vence_el)
);

create index renovaciones_por_alcance on renovaciones (empresa_id, linea);

-- Contrato 24.3.3: lo que identifica al registro y su conservación no cambian, aunque el código lo intentara.
create function stc.constancia_inmutable() returns trigger
language plpgsql as $$
begin
  if new.id is distinct from old.id
     or new.registrado_por is distinct from old.registrado_por
     or new.registrado_en is distinct from old.registrado_en
     or new.conservar_hasta is distinct from old.conservar_hasta then
    raise exception 'stc.%: el id, quién y cuándo lo registró y hasta cuándo se conserva no cambian', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- Contrato 7.7.2: la licencia o el contrato respaldan un sistema real; el simulador no lleva ninguno. Una renovación
-- no se pasa a otro sistema.
create function stc.renovacion_de_sistema_real() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.sistema_id is distinct from old.sistema_id then
    raise exception 'stc.renovaciones: una renovación no se pasa a otro sistema' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from stc.sistemas_conectados s where s.id = new.sistema_id and s.tipo = 'simulador') then
    raise exception 'stc.renovaciones: el simulador no lleva licencia ni contrato' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create function stc.simulador_sin_renovaciones() returns trigger
language plpgsql as $$
begin
  if new.tipo = 'simulador' and exists (select 1 from stc.renovaciones r where r.sistema_id = new.id) then
    raise exception 'stc.sistemas_conectados: un sistema con renovaciones no pasa a ser el simulador'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger constancia_inmutable before update on sistemas_conectados
  for each row execute function stc.constancia_inmutable();
create trigger simulador_sin_renovaciones before update of tipo on sistemas_conectados
  for each row execute function stc.simulador_sin_renovaciones();

create trigger rechazar_borrado before delete on renovaciones
  for each row execute function stc.rechazar_borrado();
create trigger rechazar_truncate before truncate on renovaciones
  for each statement execute function stc.rechazar_borrado();
create trigger empresa_inmutable before update on renovaciones
  for each row execute function stc.empresa_inmutable();
create trigger constancia_inmutable before update on renovaciones
  for each row execute function stc.constancia_inmutable();
create trigger renovacion_de_sistema_real before insert or update on renovaciones
  for each row execute function stc.renovacion_de_sistema_real();

-- La aplicación (crm_app, ADR 0011) lee, agrega y corrige las renovaciones; no las borra.
select plataforma.otorgar_a_app('renovaciones', array['select', 'insert', 'update']);
