-- Lo que se emite para la CNRT y la constancia de su envío (T1-72; REQ-SUC-014, REQ-SUC-015 y REQ-SUC-018; técnico 8.4.1;
-- contrato 7.6.5.1; SO-PE-001 V.1.5, V.1.12 y formulario /01). Reglas en `src/dominio/remisionALaCnrt.ts`; casos de uso en
-- `src/aplicacion/documentosALaCnrt.ts`.
--
-- - `documentos_a_la_cnrt` (inalterable): cada parte diario o registro semestral emitido, con su plantilla, versión,
--   corte y huella. Los datos con los que se generó y el PDF los guarda `informes.emitidos` (el `id` es el del informe):
--   con ellos se regenera idéntico aunque después cambien los sucesos. Uno solo por período, versión y corte: pedirlo de
--   nuevo da el mismo archivo.
-- - `envios_a_la_cnrt` (0015) suma qué documento se envió, con su huella, el canal, a quién, la constancia y, si lo hay, el
--   archivo que lo prueba. Sin documento ni constancia no hay envío. Hasta esta migración nada la escribía (T1-36), así
--   que las columnas nacen obligatorias; si alguna base tuviera filas, falla acá en lugar de inventarles una constancia.
-- - `validaciones_de_envio_a_la_cnrt` (inalterable): la decisión de otra persona sobre un envío cargado tarde con una
--   hora declarada en plazo, como la del hecho relevante (0030; `plan/decisiones.md`, 2026-12-18).
--
-- Ley 25.326: el destinatario, la constancia y quién registró el envío, y el fundamento de la decisión y quién la tomó,
-- van marcados `reservado`: no salen en las exportaciones sin el rol de datos reservados.

create table documentos_a_la_cnrt (
  id text primary key check (id ~ '^inf_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  tipo text not null check (tipo in ('parte_diario', 'registro_semestral')),
  periodo text not null,
  plantilla text not null check (btrim(plantilla) <> ''),
  version_plantilla integer not null check (version_plantilla > 0),
  -- Lo cargado hasta esta hora es lo que entra en el documento.
  corte timestamptz not null,
  -- SHA-256 del PDF.
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  -- Los ids de los sucesos que lleva, y los textos libres que salieron «[reservado]» (`[{ numero, campo }]`).
  sucesos jsonb not null check (jsonb_typeof(sucesos) = 'array'),
  textos_reservados jsonb not null check (jsonb_typeof(textos_reservados) = 'array'),
  emitido_por text not null check (btrim(emitido_por) <> ''),
  emitido_en timestamptz not null,
  conservar_hasta date not null,
  constraint periodo_del_documento check (
    (tipo = 'parte_diario' and periodo ~ '^\d{4}-\d{2}-\d{2}$')
    or (tipo = 'registro_semestral' and periodo ~ '^[1-9][0-9]{0,2}$')),
  constraint un_documento_por_version_y_corte unique (empresa_id, linea, tipo, periodo, version_plantilla, corte),
  -- El envío apunta al documento con su período y su huella: no puede declarar otros.
  constraint documento_con_su_huella unique (id, empresa_id, linea, tipo, periodo, huella)
);

alter table envios_a_la_cnrt
  add column documento_id text not null,
  add column huella text not null,
  add column canal text not null check (canal in ('correo_electronico', 'nota', 'tramites_a_distancia')),
  add column destinatario text not null check (btrim(destinatario) <> ''),
  add column constancia text not null check (btrim(constancia) <> ''),
  -- El archivo que prueba el envío (el acuse, el correo enviado), en el almacén con bloqueo de objetos.
  add column archivo_clave text unique,
  add column archivo_version text,
  add column archivo_huella text check (archivo_huella ~ '^[0-9a-f]{64}$'),
  add column archivo_tipo text,
  add constraint envio_del_documento foreign key (documento_id, empresa_id, linea, tipo, periodo, huella)
    references documentos_a_la_cnrt (id, empresa_id, linea, tipo, periodo, huella),
  add constraint archivo_entero check (
    num_nonnulls(archivo_clave, archivo_version, archivo_huella, archivo_tipo) in (0, 4));

create index envios_a_la_cnrt_por_documento on envios_a_la_cnrt (documento_id);

create table validaciones_de_envio_a_la_cnrt (
  id text primary key check (id ~ '^vec_[0-9a-f-]{36}$'),
  envio_id text not null references envios_a_la_cnrt (id),
  -- Las del envío: la exportación del módulo filtra la tabla por el alcance.
  empresa_id text not null check (empresa_id <> ''),
  linea text not null,
  decision text not null check (decision in ('aprobada', 'rechazada')),
  fundamento text not null check (btrim(fundamento) <> ''),
  -- El cargo de Jefe de UP de toda la línea (`textoDeCargo` de @crm/identidad): el documento no es de un ramal.
  cargo_ocupado text not null check (cargo_ocupado ~ '^jefe_up(@[^@/[:space:]]+)?$'),
  decidida_por text not null check (btrim(decidida_por) <> ''),
  decidida_en timestamptz not null,
  conservar_hasta date not null,
  constraint una_validacion_por_envio unique (envio_id)
);

comment on column documentos_a_la_cnrt.emitido_por is 'reservado: quién emitió el documento (Ley 25.326, art. 4).';
comment on column envios_a_la_cnrt.destinatario is
  'reservado: a quién se envió, puede ser el correo o el nombre de una persona (Ley 25.326).';
comment on column envios_a_la_cnrt.constancia is
  'reservado: texto libre, puede nombrar a una persona (Ley 25.326).';
comment on column envios_a_la_cnrt.registrado_por is 'reservado: quién registró el envío (Ley 25.326, art. 4).';
comment on column validaciones_de_envio_a_la_cnrt.fundamento is
  'reservado: texto libre de quien decidió, puede nombrar a una persona (Ley 25.326).';
comment on column validaciones_de_envio_a_la_cnrt.decidida_por is 'reservado: quién validó el envío (Ley 25.326, art. 4).';
comment on column validaciones_de_envio_a_la_cnrt.cargo_ocupado is
  'reservado: el cargo de quien validó el envío (Ley 25.326, art. 4).';

do $$
declare
  tabla text;
begin
  foreach tabla in array array['documentos_a_la_cnrt', 'validaciones_de_envio_a_la_cnrt'] loop
    execute format('create trigger rechazar_borrado before delete on sucesos.%I
      for each row execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger rechazar_truncate before truncate on sucesos.%I
      for each statement execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger conservacion_no_se_acorta before update of conservar_hasta on sucesos.%I
      for each row execute function sucesos.conservacion_no_se_acorta()', tabla);
    execute format('create trigger rechazar_cambio before update on sucesos.%I
      for each row execute function sucesos.rechazar_cambio()', tabla);
    perform plataforma.otorgar_a_app(format('sucesos.%I', tabla)::regclass, array['select', 'insert', 'update']);
  end loop;
end;
$$;

-- Separación de funciones (`plan/decisiones.md`, 2026-12-18): no decide quien registró el envío (que es quien cargó su
-- archivo), y sin archivo no hay nada que validar.
create function sucesos.validacion_de_envio_por_otra_persona() returns trigger
language plpgsql as $$
begin
  if not exists (
    select 1 from sucesos.envios_a_la_cnrt e
     where e.id = new.envio_id and e.empresa_id = new.empresa_id and e.linea = new.linea
       and e.archivo_clave is not null and e.registrado_por <> new.decidida_por
  ) then
    raise exception 'sucesos.%: valida el envío otra persona que la que lo registró, y con su archivo', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function sucesos.validacion_de_envio_por_otra_persona() from public;

create trigger validacion_de_envio_por_otra_persona before insert on validaciones_de_envio_a_la_cnrt
  for each row execute function sucesos.validacion_de_envio_por_otra_persona();
