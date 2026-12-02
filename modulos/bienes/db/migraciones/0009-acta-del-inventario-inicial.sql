-- Acta del inventario inicial firmada fuera del sistema, con su PDF y la huella comunicada y encadenada (REQ-BIE-006;
-- contrato 5.4.2, 6.1 y 34.3; ADR 0017, opción A + D; T1-167).
--
-- T1-77 guardaba en `inventarios_iniciales.firmas` unas «constancias de firma» que armaba el servidor con la huella que
-- acababa de calcular: ninguna parte firmó nada en el sistema. Se quitan (no hay datos reales: la TdP no ocurrió). El
-- acta se firma en papel o como la firmen las partes, con la huella del contenido impresa; después se carga su PDF
-- (almacén con bloqueo COMPLIANCE, `@crm/archivos`) con la constancia de quién firmó según el acta.
--
-- ADR 0017 (D): el congelamiento, la carga del acta y cada comunicación fehaciente de la huella se encadenan en la
-- auditoría, y el módulo guarda la secuencia y la huella de ese registro, para verificar contra algo que no está en la
-- misma fila.

alter table inventarios_iniciales drop column firmas;

-- El registro de la auditoría del congelamiento (`auditar` en la misma transacción). Nulo solo en un inventario
-- congelado antes de esta migración.
alter table inventarios_iniciales
  add column auditoria_secuencia bigint check (auditoria_secuencia > 0),
  add column auditoria_huella text check (auditoria_huella ~ '^[0-9a-f]{64}$'),
  add constraint registro_del_congelamiento_completo
    check ((auditoria_secuencia is null) = (auditoria_huella is null));

-- El acta firmada de un inventario: una sola, con su PDF y la constancia de quién firmó según el acta.
create table actas_de_inventario_inicial (
  id text primary key check (id ~ '^aii_[0-9a-f-]{36}$'),
  inventario_id text not null references inventarios_iniciales (id),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  -- La huella del contenido del inventario al cargar el acta: la que va impresa en el acta.
  huella_del_contenido text not null check (huella_del_contenido ~ '^[0-9a-f]{64}$'),
  -- El PDF en el almacén: clave, versión y SHA-256 que calculó el servidor (`subir` la vuelve a calcular).
  archivo_clave text not null check (archivo_clave <> ''),
  archivo_version text not null check (archivo_version <> ''),
  archivo_huella text not null check (archivo_huella ~ '^[0-9a-f]{64}$'),
  archivo_tamano bigint not null check (archivo_tamano > 0),
  -- Contrato 5.4.2: una constancia por parte (concesionario, Concedente y BCyL): representante, cargo y fecha que
  -- figuran en el acta.
  constancias jsonb not null check (jsonb_typeof(constancias) = 'array' and jsonb_array_length(constancias) = 3),
  cargada_por text not null,
  cargada_en timestamptz not null,
  auditoria_secuencia bigint not null check (auditoria_secuencia > 0),
  auditoria_huella text not null check (auditoria_huella ~ '^[0-9a-f]{64}$'),
  constraint un_acta_por_inventario unique (inventario_id)
);

create index actas_de_inventario_inicial_por_linea on actas_de_inventario_inicial (empresa_id, linea);

-- Contrato 34.3: cada comunicación fehaciente de la huella del contenido y la del PDF, con su constancia de envío o
-- recepción en el almacén.
create table comunicaciones_de_la_huella (
  id text primary key check (id ~ '^chi_[0-9a-f-]{36}$'),
  inventario_id text not null references inventarios_iniciales (id),
  acta_id text not null references actas_de_inventario_inicial (id),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  medio text not null check (medio in ('carta_documento', 'nota_con_cargo', 'correo_electronico')),
  destinatarios text[] not null
    check (cardinality(destinatarios) between 1 and 3 and destinatarios <@ array['cnrt', 'concedente', 'bcyl']),
  fecha_de_envio date not null,
  huella_del_contenido text not null check (huella_del_contenido ~ '^[0-9a-f]{64}$'),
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

create index comunicaciones_de_la_huella_por_inventario on comunicaciones_de_la_huella (inventario_id);
create index comunicaciones_de_la_huella_por_linea on comunicaciones_de_la_huella (empresa_id, linea);

-- El acta cargada y la comunicación registrada no se editan ni se borran, como el inventario.
create trigger rechazar_borrado before delete on actas_de_inventario_inicial
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on actas_de_inventario_inicial
  for each statement execute function bienes.rechazar_borrado();
create trigger constancia_inmutable before update on actas_de_inventario_inicial
  for each row execute function bienes.constancia_inmutable();

create trigger rechazar_borrado before delete on comunicaciones_de_la_huella
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on comunicaciones_de_la_huella
  for each statement execute function bienes.rechazar_borrado();
create trigger constancia_inmutable before update on comunicaciones_de_la_huella
  for each row execute function bienes.constancia_inmutable();

-- La aplicación (crm_app, ADR 0011): se leen y se agregan.
select plataforma.otorgar_a_app('actas_de_inventario_inicial', array['select', 'insert']);
select plataforma.otorgar_a_app('comunicaciones_de_la_huella', array['select', 'insert']);
