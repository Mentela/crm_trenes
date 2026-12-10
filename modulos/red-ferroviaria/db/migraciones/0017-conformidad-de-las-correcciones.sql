-- Conformidad de BCyL o de la CNRT a las correcciones del informe inicial (REQ-RED-022 y REQ-RED-023; T1-210).
--
-- Contrato 6.1.1 y 6.1.4 a 6.1.6: el informe inicial es conjunto (concesionario, CNRT y BCyL); una corrección de un
-- dato del pliego que carga el concesionario es una propuesta hasta que la otra parte da su conformidad. ADR 0017
-- (A + D), por la revisión de la PR #215: la conformidad es un acta o nota firmada fuera del sistema con la huella de
-- las correcciones que cubre impresa; acá queda la «constancia de quién dio la conformidad según el acta», la clave,
-- versión y huella del PDF en el almacén, la comunicación fehaciente de la huella (contrato 34.3) con su constancia, y
-- la secuencia y la huella del registro que la encadena en la auditoría. Recién con ella la corrección mueve la línea de
-- base del contrato 9.6.7.
--
-- Solo de alta: la base rechaza cualquier UPDATE, DELETE o TRUNCATE, también con el rol del migrador. Una corrección
-- tiene a lo sumo una conformidad (clave primaria de `correcciones_conformes`).

create table conformidades_de_correcciones (
  id text primary key check (id ~ '^cdc_[0-9a-f-]{36}$'),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  -- La huella SHA-256 del contenido de las correcciones que cubre: la impresa en el acta antes de firmarla.
  huella_del_contenido text not null check (huella_del_contenido ~ '^[0-9a-f]{64}$'),
  -- Constancia de quién dio la conformidad según el acta (nunca una firma).
  parte text not null check (parte in ('bcyl', 'cnrt')),
  representante text not null check (btrim(representante) <> ''),
  cargo text not null check (btrim(cargo) <> ''),
  fecha_de_la_conformidad date not null,
  -- El PDF del acta o nota de conformidad en el almacén (plataforma/archivos, COMPLIANCE).
  acta_clave text not null check (btrim(acta_clave) <> ''),
  acta_version text not null check (btrim(acta_version) <> ''),
  acta_huella text not null check (acta_huella ~ '^[0-9a-f]{64}$'),
  acta_tamano bigint not null check (acta_tamano > 0),
  -- Contrato 34.3: la comunicación fehaciente de la huella, con su constancia de envío o recepción.
  medio text not null check (medio in ('carta-documento', 'nota-con-cargo', 'correo-electronico')),
  destinatarios jsonb not null check (jsonb_typeof(destinatarios) = 'array' and destinatarios ? 'cnrt'
                                      and destinatarios ? 'bcyl'),
  fecha_de_envio date not null check (fecha_de_envio >= fecha_de_la_conformidad),
  constancia_clave text not null check (btrim(constancia_clave) <> ''),
  constancia_version text not null check (btrim(constancia_version) <> ''),
  constancia_huella text not null check (constancia_huella ~ '^[0-9a-f]{64}$'),
  constancia_tamano bigint not null check (constancia_tamano > 0),
  cargada_por text not null check (btrim(cargada_por) <> ''),
  cargada_en timestamptz not null default now(),
  -- ADR 0017 (D): el registro de la auditoría que encadena la conformidad.
  auditoria_secuencia bigint not null,
  auditoria_huella text not null check (auditoria_huella ~ '^[0-9a-f]{64}$')
);

comment on table conformidades_de_correcciones is
  'Conformidad de BCyL o de la CNRT a correcciones del informe inicial, con su acta y su huella (ADR 0017, A + D)';

create index conformidades_de_correcciones_por_linea on conformidades_de_correcciones (linea, cargada_en);

create trigger rechazar_edicion before update on conformidades_de_correcciones
  for each row execute function red_ferroviaria.rechazar_edicion();
create trigger rechazar_borrado before delete on conformidades_de_correcciones
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on conformidades_de_correcciones
  for each statement execute function red_ferroviaria.rechazar_borrado();

-- Qué correcciones cubre cada conformidad: una corrección, a lo sumo una conformidad.
create table correcciones_conformes (
  discrepancia_id bigint primary key references discrepancias_del_informe_inicial (id),
  conformidad_id text not null references conformidades_de_correcciones (id)
);

comment on table correcciones_conformes is
  'Las correcciones del informe inicial que cubre cada conformidad; una corrección tiene a lo sumo una (T1-210)';

create index correcciones_conformes_por_conformidad on correcciones_conformes (conformidad_id);

-- Solo una corrección (no una observación de estado) de la misma línea que la conformidad.
create function red_ferroviaria.exigir_correccion_de_la_linea() returns trigger
language plpgsql as $$
declare
  d record;
  linea_de_la_conformidad text;
begin
  select linea into linea_de_la_conformidad from red_ferroviaria.conformidades_de_correcciones
   where id = new.conformidad_id;
  select tipo, linea into d from red_ferroviaria.discrepancias_del_informe_inicial where id = new.discrepancia_id;
  if d.tipo is distinct from 'correccion' or d.linea is distinct from linea_de_la_conformidad then
    raise exception using errcode = 'check_violation',
      message = format('red_ferroviaria.correcciones_conformes: la discrepancia %s no es una corrección de %s',
                       new.discrepancia_id, linea_de_la_conformidad);
  end if;
  return new;
end;
$$;

create trigger exigir_correccion_de_la_linea before insert on correcciones_conformes
  for each row execute function red_ferroviaria.exigir_correccion_de_la_linea();
create trigger rechazar_edicion before update on correcciones_conformes
  for each row execute function red_ferroviaria.rechazar_edicion();
create trigger rechazar_borrado before delete on correcciones_conformes
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on correcciones_conformes
  for each statement execute function red_ferroviaria.rechazar_borrado();

-- ADR 0011: la aplicación lee y agrega; nunca edita ni borra.
select plataforma.otorgar_a_app('conformidades_de_correcciones', array['select', 'insert']);
select plataforma.otorgar_a_app('correcciones_conformes', array['select', 'insert']);
