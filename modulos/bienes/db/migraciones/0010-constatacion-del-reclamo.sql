-- Constatación de la AC en el reclamo, con el acta adjunta con su huella, confirmada por otra persona y encadenada
-- (REQ-BIE-007; contrato 9.6.7 y 34.3; anexo IV 5, regla general; ADR 0017, opción A + D; T1-175).
--
-- Hasta acá el escudo del 9.6.7 salía del `estado_constatado` que cargaba en el alta un rol del concesionario, el que se
-- beneficia del escudo. Ahora el escudo pide el acta (o el acuse) de constatación de la AC: su PDF en el almacén con su
-- SHA-256, el estado que figura en ella y la constancia de quién constató según el acta, cargados en un mismo paso; y
-- la confirmación, en un paso propio, de una persona distinta de quien cargó el acta. Los reclamos ya cargados no
-- tienen acta: quedan pendientes de constatación (esta migración no inventa actas).
--
-- Las tablas no llevan empresa, línea ni ramal: se autorizan a través de su reclamo, que no cambia de empresa y, con la
-- constatación, tampoco de bien.

-- El acta de constatación de un reclamo: una sola, con su PDF, el estado constatado y quién constató según el acta.
create table constataciones_de_reclamo (
  id text primary key check (id ~ '^cra_[0-9a-f-]{36}$'),
  reclamo_id text not null references reclamos_de_la_ac (id),
  -- El estado que figura en el acta (contrato 9.6.7): califica el peor entre este y el declarado en el alta del reclamo
  -- (revisión de la PR #248).
  estado_constatado text not null check (estado_constatado in ('bueno', 'regular', 'malo', 'fuera_de_servicio')),
  -- Constancia de quién constató según el acta: nombre y cargo en la AC y la fecha que figura en ella.
  constato_nombre text not null check (btrim(constato_nombre) <> '' and length(constato_nombre) <= 300),
  constato_cargo text not null check (btrim(constato_cargo) <> '' and length(constato_cargo) <= 300),
  fecha_de_constatacion date not null,
  -- El PDF en el almacén: clave, versión y SHA-256 que calculó el servidor (`subir` la vuelve a calcular).
  archivo_clave text not null check (archivo_clave <> ''),
  archivo_version text not null check (archivo_version <> ''),
  archivo_huella text not null check (archivo_huella ~ '^[0-9a-f]{64}$'),
  archivo_tamano bigint not null check (archivo_tamano > 0),
  cargada_por text not null,
  cargada_en timestamptz not null,
  auditoria_secuencia bigint not null check (auditoria_secuencia > 0),
  auditoria_huella text not null check (auditoria_huella ~ '^[0-9a-f]{64}$'),
  constraint una_constatacion_por_reclamo unique (reclamo_id)
);

create index constataciones_de_reclamo_por_huella on constataciones_de_reclamo (archivo_huella);

-- Revisión de la PR #200: la misma acta no respalda dos reclamos. Revisión de la PR #248: entre los reclamos de la
-- misma empresa (la de su reclamo, que no cambia); global, otra empresa podría bloquear el escudo adjuntando el mismo
-- PDF y el 409 le confirmaría que ese PDF existe. El candado por empresa y huella ordena dos cargas a la vez: la segunda
-- espera a que la primera termine y, en READ COMMITTED, la ve.
create function bienes.huella_del_acta_unica_por_empresa() returns trigger
language plpgsql as $$
declare
  empresa text;
begin
  select r.empresa_id into empresa from bienes.reclamos_de_la_ac r where r.id = new.reclamo_id;
  perform pg_advisory_xact_lock(
    hashtextextended('bienes.huella-del-acta-de-constatacion/' || coalesce(empresa, '') || '/' || new.archivo_huella, 0)
  );
  if exists (
    select 1 from bienes.constataciones_de_reclamo c
      join bienes.reclamos_de_la_ac r on r.id = c.reclamo_id
     where r.empresa_id = empresa and c.archivo_huella = new.archivo_huella and c.id <> new.id
  ) then
    raise exception 'bienes.%: esa acta de constatación ya está adjunta a otro reclamo de la empresa', tg_table_name
      using errcode = 'unique_violation', constraint = 'huella_del_acta_de_constatacion_unica';
  end if;
  return new;
end;
$$;

create trigger huella_del_acta_unica_por_empresa before insert on constataciones_de_reclamo
  for each row execute function bienes.huella_del_acta_unica_por_empresa();

-- La confirmación del escudo, en un paso propio y por otra persona (separación de funciones; revisión de la PR #200).
create table confirmaciones_de_constatacion (
  id text primary key check (id ~ '^ccr_[0-9a-f-]{36}$'),
  constatacion_id text not null references constataciones_de_reclamo (id),
  reclamo_id text not null references reclamos_de_la_ac (id),
  confirmada_por text not null,
  confirmada_en timestamptz not null,
  auditoria_secuencia bigint not null check (auditoria_secuencia > 0),
  auditoria_huella text not null check (auditoria_huella ~ '^[0-9a-f]{64}$'),
  constraint una_confirmacion_por_constatacion unique (constatacion_id),
  constraint una_confirmacion_por_reclamo unique (reclamo_id)
);

-- La base también exige que confirme otra persona y que la confirmación sea de la constatación de ese reclamo.
create function bienes.confirmacion_de_otra_persona() returns trigger
language plpgsql as $$
declare
  constatacion record;
begin
  select reclamo_id, cargada_por into constatacion from bienes.constataciones_de_reclamo where id = new.constatacion_id;
  if constatacion.reclamo_id is distinct from new.reclamo_id then
    raise exception 'bienes.%: la confirmación es de la constatación de otro reclamo', tg_table_name
      using errcode = 'check_violation';
  end if;
  if constatacion.cargada_por = new.confirmada_por then
    raise exception 'bienes.%: confirma una persona distinta de quien cargó el acta de constatación', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger confirmacion_de_otra_persona before insert on confirmaciones_de_constatacion
  for each row execute function bienes.confirmacion_de_otra_persona();

-- Contrato 34.3: cada comunicación fehaciente de la huella del acta de constatación, con su constancia de envío.
create table comunicaciones_de_constatacion (
  id text primary key check (id ~ '^ccc_[0-9a-f-]{36}$'),
  constatacion_id text not null references constataciones_de_reclamo (id),
  reclamo_id text not null references reclamos_de_la_ac (id),
  medio text not null check (medio in ('carta_documento', 'nota_con_cargo', 'correo_electronico')),
  destinatarios text[] not null
    check (cardinality(destinatarios) between 1 and 3 and destinatarios <@ array['cnrt', 'concedente', 'bcyl']),
  fecha_de_envio date not null,
  huella_del_acta text not null check (huella_del_acta ~ '^[0-9a-f]{64}$'),
  constancia_clave text not null check (constancia_clave <> ''),
  constancia_version text not null check (constancia_version <> ''),
  constancia_huella text not null check (constancia_huella ~ '^[0-9a-f]{64}$'),
  constancia_tamano bigint not null check (constancia_tamano > 0),
  registrada_por text not null,
  registrada_en timestamptz not null,
  auditoria_secuencia bigint not null check (auditoria_secuencia > 0),
  auditoria_huella text not null check (auditoria_huella ~ '^[0-9a-f]{64}$')
);

create index comunicaciones_de_constatacion_por_reclamo on comunicaciones_de_constatacion (reclamo_id);

-- La constatación, su confirmación y la comunicación no se editan ni se borran.
create trigger rechazar_borrado before delete on constataciones_de_reclamo
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on constataciones_de_reclamo
  for each statement execute function bienes.rechazar_borrado();
create trigger constancia_inmutable before update on constataciones_de_reclamo
  for each row execute function bienes.constancia_inmutable();

create trigger rechazar_borrado before delete on confirmaciones_de_constatacion
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on confirmaciones_de_constatacion
  for each statement execute function bienes.rechazar_borrado();
create trigger constancia_inmutable before update on confirmaciones_de_constatacion
  for each row execute function bienes.constancia_inmutable();

create trigger rechazar_borrado before delete on comunicaciones_de_constatacion
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on comunicaciones_de_constatacion
  for each statement execute function bienes.rechazar_borrado();
create trigger constancia_inmutable before update on comunicaciones_de_constatacion
  for each row execute function bienes.constancia_inmutable();

-- Contrato 9.6.7: con el acta de constatación adjunta, el reclamo tampoco cambia de bien (la constatación es de ese bien
-- y el bien elige la línea de base), como con el estado constatado del alta.
create or replace function bienes.reclamo_datos_de_la_ac_inmutables() returns trigger
language plpgsql as $$
begin
  if new.fecha is distinct from old.fecha
     or new.referencia is distinct from old.referencia
     or new.estado_constatado is distinct from old.estado_constatado
     or ((old.estado_constatado is not null
          or exists (select 1 from bienes.constataciones_de_reclamo c where c.reclamo_id = old.id))
         and new.bien_id is distinct from old.bien_id) then
    raise exception 'bienes.%: la fecha, la referencia, el estado constatado y el bien constatado de un reclamo de la AC no cambian', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- La aplicación (crm_app, ADR 0011): se leen y se agregan.
select plataforma.otorgar_a_app('constataciones_de_reclamo', array['select', 'insert']);
select plataforma.otorgar_a_app('confirmaciones_de_constatacion', array['select', 'insert']);
select plataforma.otorgar_a_app('comunicaciones_de_constatacion', array['select', 'insert']);
