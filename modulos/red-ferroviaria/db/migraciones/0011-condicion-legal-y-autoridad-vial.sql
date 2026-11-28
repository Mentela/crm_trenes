-- Condición legal de los cruces, acciones legales y baja de un PaN (REQ-RED-014); autoridad vial de cada PaN y
-- señales P.1 y P.3 colocadas por el concesionario (REQ-RED-015).
--
-- Anexo IV 5.3.3: «Paso vehicular no autorizado: existencia sin haber iniciado acciones legales», 10.000 UP; SO-PE-001
-- V.3.3.4 (cruce irregular, que se trata como no autorizado); técnico 25.3.10.4 (antecedentes de habilitación y vigencia
-- del cruce). Técnico 27.10.3 y 27.10.4 (Dto. 747/1988): el ferrocarril coloca las señales P.1 y P.3 y puede reclamar
-- el pago a cada autoridad vial; 27.10.5–6: el cierre se coordina con la autoridad vial local.
--
-- La condición legal y la autoridad vial cambian con el tiempo: son versiones con su vigencia y el cambio que las
-- respalda (REQ-RED-033). «Sin dato» es no tener versión ese día. Las acciones legales y las colocaciones de señales
-- son hechos con fecha y constancia: solo se agregan. La baja de un PaN le pone fecha (`vigente_hasta`) y cierra sus
-- versiones abiertas: nada se borra (contrato 24.3.3). Sin claves foráneas, como el resto del esquema.

alter table pasos_a_nivel add column vigente_hasta date;

comment on column pasos_a_nivel.vigente_hasta is
  'Baja del PaN (exclusive; null mientras rige): su historia se conserva (REQ-RED-014)';

-- La fila del anexo sigue sin pisarse; solo se le pone la baja, una vez.
drop trigger pisar on pasos_a_nivel;
create trigger pisar before update of id, linea, ramal, km, denominacion, provincia, tipo, caracter, sin_dato, archivo,
    pagina, fila, texto, datos, importacion_id, registrado_en on pasos_a_nivel
  for each row execute function red_ferroviaria.proteger_historia('pisar');
create trigger baja before update of vigente_hasta on pasos_a_nivel
  for each row execute function red_ferroviaria.proteger_historia('baja');

create table condiciones_legales_de_pasos (
  id bigint generated always as identity primary key,
  paso_a_nivel_id bigint not null,
  condicion text not null check (condicion in ('autorizado', 'no-autorizado')),
  -- Técnico 25.3.10.4: el antecedente de habilitación y vigencia del cruce (acto, expediente o convenio).
  antecedente text check (btrim(antecedente) <> ''),
  cambio_id bigint not null,
  vigente_desde date not null,
  vigente_hasta date,
  registrado_en timestamptz not null default now(),
  constraint condiciones_legales_de_pasos_autorizado_con_antecedente
    check (condicion <> 'autorizado' or antecedente is not null),
  constraint condiciones_legales_de_pasos_vigencia check (vigente_hasta > vigente_desde),
  constraint condiciones_legales_de_pasos_sin_superponer exclude using gist (
    paso_a_nivel_id with =,
    daterange(vigente_desde, vigente_hasta) with &&
  )
);

comment on table condiciones_legales_de_pasos is
  'Condición legal de cada cruce (autorizado con su antecedente o no autorizado), versionada (REQ-RED-014)';

create table acciones_legales_de_pasos (
  id bigint generated always as identity primary key,
  paso_a_nivel_id bigint not null,
  fecha date not null,
  tipo text not null check (btrim(tipo) <> ''),
  constancia text not null check (btrim(constancia) <> ''),
  actor text not null check (btrim(actor) <> ''),
  registrado_en timestamptz not null default now()
);

comment on table acciones_legales_de_pasos is
  'Acciones legales iniciadas por un cruce no autorizado, con fecha, tipo y constancia (REQ-RED-014; anexo IV 5.3.3)';

create index acciones_legales_de_pasos_por_paso on acciones_legales_de_pasos (paso_a_nivel_id, fecha);

create table autoridades_viales_de_pasos (
  id bigint generated always as identity primary key,
  paso_a_nivel_id bigint not null,
  nivel text not null check (nivel in ('nacional', 'provincial', 'municipal')),
  nombre text not null check (btrim(nombre) <> ''),
  cambio_id bigint not null,
  vigente_desde date not null,
  vigente_hasta date,
  registrado_en timestamptz not null default now(),
  constraint autoridades_viales_de_pasos_vigencia check (vigente_hasta > vigente_desde),
  constraint autoridades_viales_de_pasos_sin_superponer exclude using gist (
    paso_a_nivel_id with =,
    daterange(vigente_desde, vigente_hasta) with &&
  )
);

comment on table autoridades_viales_de_pasos is
  'Autoridad vial (nacional, provincial o municipal) de cada PaN vehicular, versionada (REQ-RED-015; técnico 27.10.4)';

create table senales_colocadas_en_pasos (
  id bigint generated always as identity primary key,
  paso_a_nivel_id bigint not null,
  senal text not null check (senal in ('p1', 'p3')),
  fecha date not null,
  constancia text not null check (btrim(constancia) <> ''),
  actor text not null check (btrim(actor) <> ''),
  registrado_en timestamptz not null default now(),
  constraint senales_colocadas_en_pasos_unica unique (paso_a_nivel_id, senal, fecha)
);

comment on table senales_colocadas_en_pasos is
  'Señales P.1 y P.3 colocadas por el concesionario, con su fecha: base del reclamo de pago (REQ-RED-015)';

create trigger rechazar_borrado before delete on condiciones_legales_de_pasos
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on condiciones_legales_de_pasos
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update of id, paso_a_nivel_id, condicion, antecedente, cambio_id, vigente_desde,
    registrado_en on condiciones_legales_de_pasos
  for each row execute function red_ferroviaria.proteger_historia('pisar');
create trigger baja before update of vigente_hasta on condiciones_legales_de_pasos
  for each row execute function red_ferroviaria.proteger_historia('baja');

create trigger rechazar_borrado before delete on autoridades_viales_de_pasos
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on autoridades_viales_de_pasos
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update of id, paso_a_nivel_id, nivel, nombre, cambio_id, vigente_desde, registrado_en
    on autoridades_viales_de_pasos
  for each row execute function red_ferroviaria.proteger_historia('pisar');
create trigger baja before update of vigente_hasta on autoridades_viales_de_pasos
  for each row execute function red_ferroviaria.proteger_historia('baja');

create trigger rechazar_borrado before delete on acciones_legales_de_pasos
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on acciones_legales_de_pasos
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on acciones_legales_de_pasos
  for each row execute function red_ferroviaria.proteger_historia('pisar');

create trigger rechazar_borrado before delete on senales_colocadas_en_pasos
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on senales_colocadas_en_pasos
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on senales_colocadas_en_pasos
  for each row execute function red_ferroviaria.proteger_historia('pisar');

-- ADR 0011: la aplicación lee, agrega y pone la baja; nunca borra.
select plataforma.otorgar_a_app('pasos_a_nivel', array['update']);
select plataforma.otorgar_a_app('condiciones_legales_de_pasos', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('autoridades_viales_de_pasos', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('acciones_legales_de_pasos', array['select', 'insert']);
select plataforma.otorgar_a_app('senales_colocadas_en_pasos', array['select', 'insert']);
