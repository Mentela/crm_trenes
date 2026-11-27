-- Situación de cada tramo (REQ-RED-005) y responsables de mantenimiento y circulación de cada km (REQ-RED-006).
--
-- PBCP Belgrano anexo 1, p. 24; PBCP San Martín anexo 1, p. 22 y 26; técnico anexo III, p. 521, 525 y 531, y 2.3:
-- cada tramo tiene una situación vigente con su causa y el cambio que la respalda (fecha desde y acto o fundamento, en
-- `cambios`, REQ-RED-033). Una situación no se pisa: el cambio le pone la baja y crea otra; dos situaciones del mismo
-- tramo no rigen a la vez. Contrato 7.4: rehabilitar un tramo no operativo es una Obra Adicional, así que la situación
-- que lo vuelve a poner en operación guarda la habilitación de esa obra (la regla vive en el dominio).
--
-- PBCP San Martín anexo 1, p. 24, notas 1 a 6; contrato 21.1 y 21.2: en cada km concesionado hay exactamente un
-- responsable de mantenimiento y uno de circulación. Por defecto es el concesionario de la línea (no se guarda); las
-- excepciones son segmentos ramal + km desde + km hasta por función, con el cambio que las respalda (el instrumento
-- es su acto) y, para un subcontratista, la autorización del Concedente. Dos segmentos de la misma función no
-- comparten km mientras rigen a la vez (exclusión).
--
-- Conservación: como todo registro de la red, no se borran ni se pisan; solo se les pone la baja, una vez (contrato
-- 24.3.3). La línea y el ramal son de `plataforma/red`: se guardan como texto, sin clave foránea a otro esquema.
-- `tramo_id` y `cambio_id` tampoco llevan clave foránea: el caso de uso lee el tramo y crea el cambio en la misma
-- transacción, y como nada de la red se borra la referencia no puede quedar colgada. Una clave foránea hacia
-- `tramos` o `cambios` haría que su TRUNCATE falle por la referencia antes de llegar a `rechazar_borrado()`.

create table situaciones (
  id bigint generated always as identity primary key,
  -- El tramo (el id de su primera versión, el `tramoId` de los eventos).
  tramo_id bigint not null,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  situacion text not null check (situacion in ('en-operacion', 'a-la-demanda', 'sin-operacion', 'sin-circulacion',
    'clausurado-transitorio', 'clausurado-definitivo', 'en-traspaso')),
  causa text not null check (btrim(causa) <> ''),
  habilitacion_obra text check (btrim(habilitacion_obra) <> ''),
  habilitacion_acto text check (btrim(habilitacion_acto) <> ''),
  habilitacion_fecha date,
  cambio_id bigint not null,
  vigente_desde date not null,
  vigente_hasta date,
  registrado_en timestamptz not null default now(),
  constraint situaciones_vigencia check (vigente_hasta > vigente_desde),
  -- La habilitación de la obra va completa o no va.
  constraint situaciones_habilitacion_completa check (
    (habilitacion_obra is null) = (habilitacion_acto is null) and (habilitacion_obra is null) = (habilitacion_fecha is null)
  ),
  constraint situaciones_sin_superponer exclude using gist (
    tramo_id with =,
    daterange(vigente_desde, vigente_hasta) with &&
  )
);

comment on table situaciones is
  'Situación de cada tramo con su causa, el cambio que la respalda y la habilitación de la obra (REQ-RED-005)';

create table responsables (
  id bigint generated always as identity primary key,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km_desde numeric(9, 3) not null,
  km_hasta numeric(9, 3) not null,
  funcion text not null check (funcion in ('mantenimiento', 'circulacion')),
  empresa text not null check (empresa ~ '^[a-z0-9][a-z0-9-]*$'),
  tipo text not null check (tipo in ('concesionario', 'subcontratista', 'operador-de-pasajeros', 'otra-concesion',
    'adif', 'otra-linea')),
  autorizacion_acto text check (btrim(autorizacion_acto) <> ''),
  autorizacion_fecha date,
  cambio_id bigint not null,
  vigente_desde date not null,
  vigente_hasta date,
  registrado_en timestamptz not null default now(),
  constraint responsables_con_largo check (km_desde <> km_hasta),
  constraint responsables_vigencia check (vigente_hasta > vigente_desde),
  constraint responsables_autorizacion_completa check ((autorizacion_acto is null) = (autorizacion_fecha is null)),
  -- Contrato 21.1.1: un subcontratista exige la autorización del Concedente.
  constraint responsables_subcontratista_autorizado check (tipo <> 'subcontratista' or autorizacion_acto is not null),
  constraint responsables_sin_superponer exclude using gist (
    ramal with =,
    funcion with =,
    numrange(least(km_desde, km_hasta), greatest(km_desde, km_hasta), '[)') with &&,
    daterange(vigente_desde, vigente_hasta) with &&
  )
);

comment on table responsables is
  'Responsables de mantenimiento y de circulación por segmento ramal + km, con su instrumento (REQ-RED-006)';

create index responsables_por_empresa on responsables (empresa, vigente_desde);

create trigger rechazar_borrado before delete on situaciones
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on situaciones
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update of id, tramo_id, linea, ramal, situacion, causa, habilitacion_obra,
    habilitacion_acto, habilitacion_fecha, cambio_id, vigente_desde, registrado_en on situaciones
  for each row execute function red_ferroviaria.proteger_historia('pisar');
create trigger baja before update of vigente_hasta on situaciones
  for each row execute function red_ferroviaria.proteger_historia('baja');

create trigger rechazar_borrado before delete on responsables
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on responsables
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update of id, linea, ramal, km_desde, km_hasta, funcion, empresa, tipo, autorizacion_acto,
    autorizacion_fecha, cambio_id, vigente_desde, registrado_en on responsables
  for each row execute function red_ferroviaria.proteger_historia('pisar');
create trigger baja before update of vigente_hasta on responsables
  for each row execute function red_ferroviaria.proteger_historia('baja');

-- ADR 0011: la aplicación lee, agrega y pone la baja; nunca borra.
select plataforma.otorgar_a_app('situaciones', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('responsables', array['select', 'insert', 'update']);
