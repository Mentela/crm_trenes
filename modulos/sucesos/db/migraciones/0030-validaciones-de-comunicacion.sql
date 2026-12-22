-- Validación de un envío retroactivo «a validar» (T1-358; REQ-SUC-006; contrato 24.3.1; anexo IV 5.5). Reglas en
-- `src/dominio/validacionDeEnvio.ts`; caso de uso `validarEnvio` en `src/aplicacion/comunicaciones.ts`.
--
-- - `validaciones_de_comunicacion` (inalterable, se agrega): la decisión de otro usuario con el cargo de Jefe de UP
--   (ADR 0013, opción A) sobre el envío a un destino, con su fundamento. Una sola por envío: `unique` la da también
--   ante dos validaciones simultáneas. El fundamento, quién decidió y su cargo van marcados `reservado` (Ley 25.326):
--   sin el rol de datos reservados no salen en las exportaciones. Tampoco `cumplimientos_de_reloj.registrado_por`, que
--   en el cumplimiento de una validación es quien decidió.
-- - `cumplimientos_de_reloj.motivo` suma `validacion_aprobada` (la agrega la aprobación del último destino exigido) y
--   `validacion_rechazada` (el primer rechazo). La del «a validar» anterior queda.
-- - Lo validado no cambia: ni la decisión, ni las constancias del envío decidido, ni el cumplimiento del reloj. Y el
--   reloj no sale de «a validar» sin la aprobación de cada destino o un rechazo; con un rechazo, a la hora del registro.

create table validaciones_de_comunicacion (
  id text primary key check (id ~ '^vdc_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  comunicacion_id text not null,
  decision text not null check (decision in ('aprobada', 'rechazada')),
  fundamento text not null check (btrim(fundamento) <> ''),
  -- El cargo de Jefe de UP tal como lo ocupaba quien decidió (`textoDeCargo` de @crm/identidad), como en la 0027.
  cargo_ocupado text not null check (cargo_ocupado ~ '^jefe_up(@[^@/[:space:]]+(/[^@/[:space:]]+)?)?$'),
  decidida_por text not null check (btrim(decidida_por) <> ''),
  decidida_en timestamptz not null,
  conservar_hasta date not null,
  constraint validacion_de_la_comunicacion foreign key (comunicacion_id, suceso_id)
    references comunicaciones_del_suceso (id, suceso_id),
  constraint una_validacion_por_comunicacion unique (comunicacion_id)
);

create index validaciones_de_comunicacion_por_suceso on validaciones_de_comunicacion (suceso_id);

comment on column validaciones_de_comunicacion.fundamento is
  'reservado: texto libre de quien decidió, puede nombrar a una persona (Ley 25.326). La exportación lo incluye solo con el rol datos_reservados.';
comment on column validaciones_de_comunicacion.decidida_por is
  'reservado: quién validó el envío (Ley 25.326, art. 4). Lo ve quien ve el fundamento.';
comment on column validaciones_de_comunicacion.cargo_ocupado is
  'reservado: el cargo de quien validó el envío (Ley 25.326, art. 4). Lo ve quien ve el fundamento.';
comment on column cumplimientos_de_reloj.registrado_por is
  'reservado: en el cumplimiento de una validación es quien decidió (Ley 25.326, art. 4). Lo ve quien ve el fundamento.';

do $$
begin
  execute 'create trigger rechazar_borrado before delete on sucesos.validaciones_de_comunicacion
    for each row execute function sucesos.rechazar_borrado()';
  execute 'create trigger rechazar_truncate before truncate on sucesos.validaciones_de_comunicacion
    for each statement execute function sucesos.rechazar_borrado()';
  execute 'create trigger conservacion_no_se_acorta before update of conservar_hasta on sucesos.validaciones_de_comunicacion
    for each row execute function sucesos.conservacion_no_se_acorta()';
  execute 'create trigger suceso_inmutable before update of suceso_id on sucesos.validaciones_de_comunicacion
    for each row execute function sucesos.suceso_inmutable()';
  execute 'create trigger valor_inalterable before update on sucesos.validaciones_de_comunicacion
    for each row execute function sucesos.rechazar_cambio()';
  perform plataforma.otorgar_a_app('sucesos.validaciones_de_comunicacion'::regclass, array['select', 'insert', 'update']);
end;
$$;

-- Separación de funciones (plan/decisiones.md, 2026-12-18; contrato 24.3.1): no decide quien registró el envío, ni quien
-- cargó o asoció una de sus evidencias. Y sin evidencia no hay nada que validar.
create function sucesos.validacion_con_separacion_de_funciones() returns trigger
language plpgsql as $$
begin
  if not exists (
    select 1 from sucesos.constancias_de_comunicacion k where k.comunicacion_id = new.comunicacion_id
  ) then
    raise exception 'sucesos.%: el envío no tiene una evidencia asociada que validar', tg_table_name
      using errcode = 'check_violation';
  end if;
  if exists (
    select 1 from sucesos.comunicaciones_del_suceso c
     where c.id = new.comunicacion_id and c.registrado_por = new.decidida_por
  ) or exists (
    select 1 from sucesos.constancias_de_comunicacion k
      join sucesos.evidencias_del_suceso e on e.id = k.evidencia_id
     where k.comunicacion_id = new.comunicacion_id and new.decidida_por in (k.asociada_por, e.cargada_por)
  ) then
    raise exception 'sucesos.%: el envío lo valida otro usuario que el que lo registró o cargó su evidencia', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger validacion_con_separacion_de_funciones before insert on validaciones_de_comunicacion
  for each row execute function sucesos.validacion_con_separacion_de_funciones();

-- Lo que se decidió se decidió con esas evidencias.
create function sucesos.constancia_de_envio_sin_validar() returns trigger
language plpgsql as $$
begin
  if exists (
    select 1 from sucesos.validaciones_de_comunicacion v where v.comunicacion_id = new.comunicacion_id
  ) then
    raise exception 'sucesos.%: el envío ya se validó y sus constancias no cambian', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger constancia_de_envio_sin_validar before insert on constancias_de_comunicacion
  for each row execute function sucesos.constancia_de_envio_sin_validar();

alter table cumplimientos_de_reloj drop constraint cumplimientos_de_reloj_motivo_check;
alter table cumplimientos_de_reloj add constraint cumplimientos_de_reloj_motivo_check
  check (motivo in ('envio', 'envio_retroactivo_sin_constancia', 'constancia_asociada', 'envio_retroactivo_a_validar',
    'constancia_asociada_a_validar', 'validacion_aprobada', 'validacion_rechazada'));

-- Contrato 24.3.1: al Concedente y a la CNRT. Si algún envío del hecho relevante del suceso no tiene su decisión.
create function sucesos.falta_validar_un_destino(del_suceso text) returns boolean
language sql stable as $$
  select exists (
    select 1 from sucesos.comunicaciones_del_suceso c
     where c.suceso_id = del_suceso and c.tipo = 'hecho_relevante' and c.destino is not null
       and not exists (select 1 from sucesos.validaciones_de_comunicacion v where v.comunicacion_id = c.id)
  );
$$;

-- Contrato 24.3.1 y anexo IV 5.5: la obligación es con los dos; con uno rechazado ya no se cumplió en plazo.
create function sucesos.hay_un_destino_rechazado(del_suceso text) returns boolean
language sql stable as $$
  select exists (
    select 1 from sucesos.validaciones_de_comunicacion v where v.suceso_id = del_suceso and v.decision = 'rechazada'
  );
$$;

create function sucesos.reloj_validado(del_reloj text) returns boolean
language sql stable as $$
  select exists (
    select 1 from sucesos.cumplimientos_de_reloj h
     where h.reloj_id = del_reloj and h.motivo in ('validacion_aprobada', 'validacion_rechazada')
  );
$$;

create function sucesos.cumplimiento_por_validacion() returns trigger
language plpgsql as $$
begin
  if sucesos.reloj_validado(new.reloj_id) then
    raise exception 'sucesos.%: el cumplimiento validado del reloj no cambia', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  if new.motivo = 'validacion_aprobada'
      and (sucesos.falta_validar_un_destino(new.suceso_id) or sucesos.hay_un_destino_rechazado(new.suceso_id)) then
    raise exception 'sucesos.%: falta aprobar el envío a un destino', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  if new.motivo = 'validacion_rechazada' and not sucesos.hay_un_destino_rechazado(new.suceso_id) then
    raise exception 'sucesos.%: ningún envío se rechazó', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger cumplimiento_por_validacion before insert on cumplimientos_de_reloj
  for each row execute function sucesos.cumplimiento_por_validacion();

create function sucesos.cumplimiento_validado_inmutable() returns trigger
language plpgsql as $$
begin
  if (new.inicio, new.vence, new.cumplido_en, new.a_validar_en, new.descartado_en)
      is not distinct from (old.inicio, old.vence, old.cumplido_en, old.a_validar_en, old.descartado_en) then
    return new;
  end if;
  if sucesos.reloj_validado(old.id) then
    raise exception 'sucesos.%: el cumplimiento validado del reloj no cambia', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  if old.a_validar_en is not null and sucesos.hay_un_destino_rechazado(old.suceso_id) then
    -- `cumplido_en` de un reloj a validar es la hora del registro (0029): el rechazo la deja como está.
    if new.cumplido_en is distinct from old.cumplido_en then
      raise exception 'sucesos.%: con un envío rechazado el reloj cumple a la hora del registro', tg_table_name
        using errcode = 'insufficient_privilege';
    end if;
  elsif old.a_validar_en is not null and sucesos.falta_validar_un_destino(old.suceso_id) then
    raise exception 'sucesos.%: el reloj sigue a validar hasta que se apruebe el envío a cada destino', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger cumplimiento_validado_inmutable before update on relojes_del_suceso
  for each row execute function sucesos.cumplimiento_validado_inmutable();
