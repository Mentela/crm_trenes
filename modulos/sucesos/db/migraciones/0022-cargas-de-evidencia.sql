-- Intención de carga de cada evidencia del suceso, registrada ANTES de subir el archivo (T1-129; REQ-SUC-010; técnico
-- 8.3.4). El almacén es COMPLIANCE: lo que llega no se borra. Hasta acá la evidencia se subía primero y se registraba
-- después; si la base fallaba en el medio, el archivo quedaba en el almacén sin ninguna fila que lo nombrara.
--
--   1. `cargas_de_evidencia`: una fila por intento, con el id que va a tener la evidencia, la clave a la que se sube,
--      el tipo, el tamaño, la huella SHA-256 calculada antes de subir, quién la carga y cuándo. Se confirma antes de
--      tocar el almacén.
--   2. Se sube el archivo a esa clave.
--   3. `evidencias_del_suceso` (0003) registra la evidencia con el mismo id.
--
-- Una carga sin evidencia con su id, pasado el tiempo de una subida, es un archivo huérfano (o una subida que no llegó):
-- se encuentra en el almacén por su clave. Las cargas también cuentan para el límite de frecuencia y de cantidad por
-- usuario y por suceso (un intento rechazado por el almacén igual ocupó una subida).
--
-- Las evidencias cargadas antes de esta migración no tienen carga: por eso no hay clave foránea de la evidencia a la
-- carga (los tests de la base insertan evidencias sueltas como crm_app).

create table cargas_de_evidencia (
  id text primary key check (id ~ '^evi_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  medida_id text,
  clave text not null unique check (btrim(clave) <> '' and length(clave) <= 512),
  tipo text not null check (btrim(tipo) <> '' and length(tipo) <= 100),
  tamano bigint not null check (tamano > 0),
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  cargada_por text not null check (btrim(cargada_por) <> ''),
  iniciada_en timestamptz not null,
  conservar_hasta date not null,
  constraint carga_de_la_medida foreign key (medida_id, suceso_id) references medidas_del_suceso (id, suceso_id)
);

-- El límite de frecuencia cuenta las cargas de un usuario en un suceso desde una hora.
create index cargas_de_evidencia_por_usuario on cargas_de_evidencia (suceso_id, cargada_por, iniciada_en);
-- La búsqueda de huérfanas recorre las cargas por hora.
create index cargas_de_evidencia_por_hora on cargas_de_evidencia (iniciada_en, id);

-- Inalterable como la evidencia: solo se extiende su conservación, y no se borra.
create trigger rechazar_borrado before delete on cargas_de_evidencia
  for each row execute function sucesos.rechazar_borrado();
create trigger rechazar_truncate before truncate on cargas_de_evidencia
  for each statement execute function sucesos.rechazar_borrado();
create trigger conservacion_no_se_acorta before update of conservar_hasta on cargas_de_evidencia
  for each row execute function sucesos.conservacion_no_se_acorta();
create trigger rechazar_cambio before update on cargas_de_evidencia
  for each row execute function sucesos.rechazar_cambio();

-- La aplicación (crm_app, ADR 0011) lee y agrega; el único UPDATE que pasa es extender la conservación.
select plataforma.otorgar_a_app('cargas_de_evidencia', array['select', 'insert', 'update']);

-- Verificación del expediente en curso, una fila por suceso (T1-129; REQ-SUC-010). Es el candado que serializa las
-- verificaciones del mismo suceso SIN retener una conexión mientras se lee el almacén: la verificación toma la fila en
-- una transacción corta (la inserta, o la retoma si la anterior ya venció), lee el almacén fuera de toda transacción y
-- la suelta en otra transacción corta (pone `vence_en` en la hora de la base). Si el proceso muere a mitad, el candado
-- vence solo. La fila no se borra (como todo el esquema): se reusa.
create table verificaciones_del_expediente (
  suceso_id text primary key references sucesos (id),
  -- Quién tiene el candado: el id que generó la verificación que lo tomó; solo esa lo suelta.
  verificacion text not null check (verificacion ~ '^ver_[0-9a-f-]{36}$'),
  tomada_en timestamptz not null,
  vence_en timestamptz not null,
  conservar_hasta date not null
);

create trigger rechazar_borrado before delete on verificaciones_del_expediente
  for each row execute function sucesos.rechazar_borrado();
create trigger rechazar_truncate before truncate on verificaciones_del_expediente
  for each statement execute function sucesos.rechazar_borrado();
create trigger conservacion_no_se_acorta before update of conservar_hasta on verificaciones_del_expediente
  for each row execute function sucesos.conservacion_no_se_acorta();

select plataforma.otorgar_a_app('verificaciones_del_expediente', array['select', 'insert', 'update']);
