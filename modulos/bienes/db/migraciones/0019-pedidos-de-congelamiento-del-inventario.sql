-- El inventario inicial lo pide congelar una persona y lo confirma otra (T1-476; REQ-BIE-006; PBCG 2.1.1.1; contrato
-- 5.4.2 y 9.6.7; plan/decisiones.md, 2026-12-25).
--
-- Congelar no tiene vuelta atrás y la fecha del acta abre los dos años de la línea de base. El pedido nace `abierto` y no
-- congela nada. La base exige lo que se puede exigir acá:
--   - un solo pedido abierto por empresa y línea, y ninguno si ya hay inventario congelado;
--   - lo confirma o lo rechaza otra persona, y lo retira la misma; se responde una vez y lo pedido no cambia;
--   - se confirma solo con el inventario congelado por esa respuesta: mismo informe, acta y huella;
--   - el inventario que dice quién lo pidió sale de un pedido abierto de esa persona, que termina confirmado con él;
--   - si se congela por la ruta de un solo paso (hasta T1-478), el pedido abierto queda `sin_efecto`.
--
-- Límite: la base no toma candados. Con dos transacciones a la vez, solo por SQL, una puede pedir mientras la otra congela
-- sin ver ese pedido, y queda un pedido abierto en una línea congelada. En la aplicación lo evita el candado por empresa y
-- línea (`candadoDelInforme`). Si pasara, ese pedido no congela nada y se termina: queda `sin_efecto` si la línea se
-- congeló en un solo paso; si se congeló con otro pedido, se rechaza o se retira.
--
-- Las columnas nuevas de `inventarios_iniciales` nacen nulas: lo ya congelado sigue válido sin segunda persona.

-- Si dos actores son la misma persona: el mismo id con otras mayúsculas u otros espacios, también los que quedan entre
-- el prefijo y el id (`usuario: Ana`), no es otra persona. Igual que `esLaMismaPersona` en el dominio: los espacios son
-- los del `\s` de JavaScript, uno por uno, porque el de PostgreSQL no toma U+00A0, U+2007, U+202F ni U+FEFF; y las
-- mayúsculas van con `pg_c_utf8`, que no depende de la configuración regional de la base.
create function bienes.es_la_misma_persona(a text, b text) returns boolean
language sql immutable parallel safe as $$
  select lower(regexp_replace(a, e.espacios, '', 'g') collate pg_c_utf8)
       = lower(regexp_replace(b, e.espacios, '', 'g') collate pg_c_utf8)
    from (values ('[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]')) as e (espacios)
$$;

create table pedidos_de_congelamiento (
  id text primary key check (id ~ '^pci_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  -- Es de la línea entera (sin ramal), como el inventario que congela.
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  informe_conjunto_id text not null references informes_conjuntos (id),
  fecha_del_acta date not null,
  referencia_del_acta text not null check (btrim(referencia_del_acta) <> '' and length(referencia_del_acta) <= 300),
  -- La huella SHA-256 de lo que se va a congelar, calculada al pedir.
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  pedido_por text not null check (pedido_por ~ '\S'),
  pedido_en timestamptz not null,
  estado text not null default 'abierto' constraint estado_conocido
    check (estado in ('abierto', 'confirmado', 'rechazado', 'retirado', 'sin_efecto')),
  -- Quién lo confirmó, lo rechazó o lo retiró. `sin_efecto` no lo respondió nadie: lo dice su inventario.
  respondido_por text check (respondido_por ~ '\S'),
  respondido_en timestamptz,
  -- Por qué se rechazó o se retiró.
  motivo text check (motivo ~ '\S' and length(motivo) <= 1000),
  -- El inventario que congeló, o el que lo dejó sin efecto. Lo comprueba `se_responde`, más exigente que una clave
  -- foránea; un inventario no se borra.
  inventario_id text,
  constraint respuesta_completa check (
    num_nulls(respondido_por, respondido_en) = case when estado in ('abierto', 'sin_efecto') then 2 else 0 end
    and (motivo is not null) = (estado in ('rechazado', 'retirado'))
    and (inventario_id is not null) = (estado in ('confirmado', 'sin_efecto'))
  ),
  -- Separación de funciones.
  constraint responde_otra_persona check (
    estado not in ('confirmado', 'rechazado') or not bienes.es_la_misma_persona(respondido_por, pedido_por)
  ),
  constraint retira_quien_pidio check (
    estado <> 'retirado' or bienes.es_la_misma_persona(respondido_por, pedido_por)
  )
);

-- El motivo es texto libre y puede nombrar a alguien (Ley 25.326): la exportación lo deja afuera sin los reservados, y
-- ni la auditoría ni los eventos lo llevan.
comment on column pedidos_de_congelamiento.motivo is
  'reservado: texto libre de quien rechaza o retira el pedido; puede nombrar a una persona (Ley 25.326)';

create unique index un_pedido_de_congelamiento_abierto on pedidos_de_congelamiento (empresa_id, linea)
  where estado = 'abierto';
create index pedidos_de_congelamiento_por_linea on pedidos_de_congelamiento (empresa_id, linea);

-- Las dos personas en lo congelado: `congelado_por` es quien confirmó. Nulas si se congeló en un solo paso.
alter table inventarios_iniciales
  add column pedido_id text unique references pedidos_de_congelamiento (id),
  add column pedido_por text,
  add constraint pedido_completo check ((pedido_id is null) = (pedido_por is null)),
  add constraint congela_otra_persona check (
    pedido_por is null or not bienes.es_la_misma_persona(congelado_por, pedido_por)
  );

create function bienes.pedido_de_congelamiento_nace_abierto() returns trigger
language plpgsql as $$
begin
  if new.estado <> 'abierto' or exists (
    select 1 from bienes.inventarios_iniciales i where i.empresa_id = new.empresa_id and i.linea = new.linea
  ) then
    raise exception 'bienes.%: un pedido nace abierto y de una línea sin inventario congelado', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger nace_abierto before insert on pedidos_de_congelamiento
  for each row execute function bienes.pedido_de_congelamiento_nace_abierto();

-- El único cambio de un pedido es cómo termina, una sola vez.
create function bienes.pedido_de_congelamiento_se_responde() returns trigger
language plpgsql as $$
begin
  if old.estado <> 'abierto' or new.estado = 'abierto'
     or (new.id, new.empresa_id, new.linea, new.informe_conjunto_id, new.fecha_del_acta, new.referencia_del_acta,
         new.huella, new.pedido_por, new.pedido_en)
        is distinct from
        (old.id, old.empresa_id, old.linea, old.informe_conjunto_id, old.fecha_del_acta, old.referencia_del_acta,
         old.huella, old.pedido_por, old.pedido_en) then
    raise exception 'bienes.%: un pedido de congelamiento termina una sola vez y lo pedido no cambia', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  if new.estado = 'confirmado' and not exists (
    select 1 from bienes.inventarios_iniciales i
     where i.id = new.inventario_id and i.pedido_id = new.id and i.congelado_por = new.respondido_por
  ) then
    raise exception 'bienes.%: un pedido se confirma con el inventario que congeló quien lo confirma', tg_table_name
      using errcode = 'check_violation';
  end if;
  if new.estado = 'sin_efecto' and not exists (
    select 1 from bienes.inventarios_iniciales i
     where i.id = new.inventario_id and i.empresa_id = new.empresa_id and i.linea = new.linea and i.pedido_id is null
  ) then
    raise exception 'bienes.%: un pedido queda sin efecto solo si la línea se congeló sin él', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger se_responde before update on pedidos_de_congelamiento
  for each row execute function bienes.pedido_de_congelamiento_se_responde();
create trigger rechazar_borrado before delete on pedidos_de_congelamiento
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on pedidos_de_congelamiento
  for each statement execute function bienes.rechazar_borrado();

-- Un inventario que nombra un pedido es exactamente lo que se pidió, y lo pidió quien dice.
create function bienes.inventario_segun_su_pedido() returns trigger
language plpgsql as $$
begin
  if new.pedido_id is not null and not exists (
    select 1 from bienes.pedidos_de_congelamiento p
     where p.id = new.pedido_id and p.estado = 'abierto' and p.pedido_por = new.pedido_por
       and p.empresa_id = new.empresa_id and p.linea = new.linea
       and p.informe_conjunto_id = new.informe_conjunto_id and p.fecha_del_acta = new.fecha_del_acta
       and p.referencia_del_acta = new.referencia_del_acta and p.huella = new.huella
  ) then
    raise exception 'bienes.%: se congela lo que dice su pedido abierto, con su huella', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger segun_su_pedido before insert on inventarios_iniciales
  for each row execute function bienes.inventario_segun_su_pedido();

-- Al terminar la transacción que congela, el pedido que nombra el inventario quedó confirmado con él y, de los que ve,
-- ningún pedido de la línea sigue abierto.
create function bienes.sin_pedido_de_congelamiento_colgado() returns trigger
language plpgsql as $$
begin
  if exists (
    select 1 from bienes.pedidos_de_congelamiento p
     where p.empresa_id = new.empresa_id and p.linea = new.linea and p.estado = 'abierto'
  ) then
    raise exception 'bienes.%: la línea % se congeló y le quedó un pedido abierto', tg_table_name, new.linea
      using errcode = 'check_violation';
  end if;
  if new.pedido_id is not null and not exists (
    select 1 from bienes.pedidos_de_congelamiento p
     where p.id = new.pedido_id and p.estado = 'confirmado' and p.inventario_id = new.id
  ) then
    raise exception 'bienes.%: el inventario de % nombra un pedido que no quedó confirmado con él', tg_table_name,
      new.linea using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

create constraint trigger sin_pedido_colgado after insert on inventarios_iniciales
  deferrable initially deferred
  for each row execute function bienes.sin_pedido_de_congelamiento_colgado();

-- ADR 0011: la aplicación pide y responde (el trigger acota el cambio); nunca borra.
select plataforma.otorgar_a_app('pedidos_de_congelamiento', array['select', 'insert', 'update']);
