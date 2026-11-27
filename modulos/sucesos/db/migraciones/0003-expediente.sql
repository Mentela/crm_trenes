-- El expediente del suceso (T1-23): el expediente, sus documentos con sus versiones y firmas, las evidencias y las
-- medidas. Los casos de uso que escriben son de T1-24 (documentos y firmas), T1-29 (evidencias) y T1-30 (medidas).
--
-- Documentos firmados (SO-PE-001 V.1.6 a V.1.11 y V.5; técnico 8.3.4, REQ-SUC-010): el contenido vive en versiones
-- numeradas. Una versión con alguna firma no se modifica: corregir el documento es agregar la versión siguiente y la
-- anterior queda con sus firmas. Cada firma se pone sobre la versión vigente y guarda la huella SHA-256 de lo que firmó.
--
-- Evidencias (técnico 8.3.4; REQ-SUC-010): el archivo vive en el almacén con bloqueo de objetos (`@crm/archivos`); acá
-- quedan su clave, su versión, su huella SHA-256, quién la produjo, cuándo se capturó y cuándo se cargó. Una evidencia
-- guardada no se modifica.
--
-- Multiempresa (contrato 7.2.10.2): como en 0002, cada tabla guarda solo el id del suceso del que cuelga y se autoriza
-- a través de él (T1-21); las que cuelgan además de un documento, una versión o una medida lo hacen con una clave
-- foránea compuesta con `suceso_id`, así la base no deja declarar un suceso distinto del de su padre.
--
-- Conservación (REQ-SUC-016; técnico 8.4.1.1, contrato 7.6.5.2 y 24.3.3): ninguna tabla admite DELETE ni TRUNCATE,
-- cada fila lleva `conservar_hasta` (fin de la concesión más 10 años, `dominio/conservacion.ts`) y esa fecha se puede
-- extender pero nunca acortar.
--
-- Datos personales (Ley 25.326): ninguna columna guarda nombres; quien firma, carga o produce una evidencia es un
-- identificador (`usuario:…`, `dispositivo:…`). Los documentos con datos reservados los marca T1-24.

-- Un expediente por suceso: lo que se presenta a Seguridad Operacional (SO-PE-001 V.1.11; REQ-SUC-008).
create table expedientes_del_suceso (
  id text primary key check (id ~ '^exp_[0-9a-f-]{36}$'),
  suceso_id text not null unique references sucesos (id),
  presentado_en timestamptz,
  presentado_por text,
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint presentacion_completa check ((presentado_en is null) = (presentado_por is null))
);

-- Los documentos del expediente (`dominio/expediente.ts`, DOCUMENTOS_DEL_EXPEDIENTE). El tipo no cambia; el contenido
-- va en sus versiones.
create table documentos_del_suceso (
  id text primary key check (id ~ '^doc_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  tipo text not null check (tipo in ('informe_descarrilamiento', 'informe_tercero', 'planilla_recursos',
    'informe_incidente', 'acta_conjunta', 'denuncia', 'relevamiento', 'informe_conjunto_final',
    'constancia_escribano')),
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  constraint documento_del_suceso unique (id, suceso_id)
);

create index documentos_del_suceso_por_suceso on documentos_del_suceso (suceso_id);

create table versiones_de_documento (
  id text primary key check (id ~ '^ver_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  documento_id text not null,
  -- 1, 2, 3…: la vigente es la de mayor número.
  numero integer not null check (numero >= 1),
  -- Campos del formulario (`CampoObligatorio` de `dominio/expediente.ts`).
  contenido jsonb not null default '{}' check (jsonb_typeof(contenido) = 'object'),
  -- SHA-256 del contenido (o del archivo, si lo hay): lo que firman las firmas.
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  -- El documento escaneado o generado, si lo hay, en el almacén de archivos.
  archivo_clave text,
  archivo_version text,
  -- Por qué se corrige: obligatorio desde la segunda versión.
  motivo text,
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint version_del_documento foreign key (documento_id, suceso_id)
    references documentos_del_suceso (id, suceso_id),
  constraint numero_unico_por_documento unique (documento_id, numero),
  constraint version_del_suceso unique (id, suceso_id),
  constraint archivo_completo check ((archivo_clave is null) = (archivo_version is null)),
  constraint correccion_con_motivo check (numero = 1 or btrim(coalesce(motivo, '')) <> '')
);

create index versiones_de_documento_por_suceso on versiones_de_documento (suceso_id);

create table firmas_de_documento (
  id text primary key check (id ~ '^fir_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  version_id text not null,
  -- `Firmante` de `dominio/expediente.ts`: el cargo que firma.
  firmante text not null check (firmante in ('jefe_via_y_obras', 'jefe_transporte', 'jefe_mecanica', 'jefe_up',
    'referente_so', 'concesionario', 'operador')),
  -- La huella de la versión firmada: la constancia de qué se firmó.
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  firmado_por text not null check (btrim(firmado_por) <> ''),
  firmado_en timestamptz not null default now(),
  conservar_hasta date not null,
  constraint firma_de_la_version foreign key (version_id, suceso_id)
    references versiones_de_documento (id, suceso_id),
  constraint firma_unica_por_version unique (version_id, firmante)
);

create index firmas_de_documento_por_suceso on firmas_de_documento (suceso_id);

-- Medidas preventivas y correctivas (técnico 8.2 y 8.3.5; contrato 7.6.3.1 y 7.6.4.4; REQ-SUC-013, T1-30).
create table medidas_del_suceso (
  id text primary key check (id ~ '^med_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  origen text not null check (origen in ('investigacion', 'cnrt', 'jst', 'otra_autoridad')),
  autoridad text,
  descripcion text not null check (btrim(descripcion) <> '' and length(descripcion) <= 4000),
  -- El cargo o área responsable, no el nombre de una persona.
  responsable text not null check (btrim(responsable) <> '' and length(responsable) <= 200),
  vence date not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'cumplida', 'verificada')),
  cumplida_en timestamptz,
  verificada_en timestamptz,
  evaluacion_de_eficacia text,
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint medida_del_suceso unique (id, suceso_id),
  constraint otra_autoridad_nombrada check (origen <> 'otra_autoridad' or btrim(coalesce(autoridad, '')) <> ''),
  constraint cumplida_con_fecha check (estado = 'pendiente' or cumplida_en is not null),
  -- REQ-SUC-013: no pasa a «verificada» sin la evaluación de eficacia.
  constraint verificada_con_eficacia check (estado <> 'verificada'
    or (verificada_en is not null and btrim(coalesce(evaluacion_de_eficacia, '')) <> ''))
);

create index medidas_del_suceso_por_suceso on medidas_del_suceso (suceso_id);
create index medidas_del_suceso_por_vencimiento on medidas_del_suceso (vence) where estado = 'pendiente';

create table evidencias_del_suceso (
  id text primary key check (id ~ '^evi_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  -- Lo que prueba, si es de un documento o de una medida (REQ-SUC-013: la medida cumplida con evidencia).
  documento_id text,
  medida_id text,
  -- Referencia exacta en el almacén: la clave y la versión identifican el contenido, la huella lo verifica.
  clave text not null unique,
  version_archivo text not null check (btrim(version_archivo) <> ''),
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  tipo text not null check (btrim(tipo) <> ''),
  tamano bigint not null check (tamano > 0),
  nombre_de_archivo text check (length(nombre_de_archivo) <= 255),
  descripcion text check (length(descripcion) <= 4000),
  -- Quién la produjo (fotografió, descargó el registrador): un identificador, nunca un nombre.
  autor text not null check (autor ~ '^[a-z][a-z_]*:\S+$'),
  capturada_en timestamptz not null,
  -- De dónde sale la hora de captura: los metadatos del archivo, el dispositivo o lo que declaró quien la carga.
  origen_de_captura text not null check (origen_de_captura in ('archivo', 'dispositivo', 'declarada')),
  cargada_por text not null check (btrim(cargada_por) <> ''),
  cargada_en timestamptz not null default now(),
  conservar_hasta date not null,
  constraint evidencia_del_documento foreign key (documento_id, suceso_id)
    references documentos_del_suceso (id, suceso_id),
  constraint evidencia_de_la_medida foreign key (medida_id, suceso_id)
    references medidas_del_suceso (id, suceso_id),
  constraint de_un_documento_o_una_medida check (documento_id is null or medida_id is null)
);

create index evidencias_del_suceso_por_suceso on evidencias_del_suceso (suceso_id);
create index evidencias_del_suceso_por_medida on evidencias_del_suceso (medida_id) where medida_id is not null;

-- Un registro inalterable (documento, firma, evidencia): solo se extiende su fecha de conservación.
create function sucesos.rechazar_cambio() returns trigger
language plpgsql as $$
begin
  if (to_jsonb(new) - 'conservar_hasta') is distinct from (to_jsonb(old) - 'conservar_hasta') then
    raise exception 'sucesos.%: el registro no se modifica; corregí con uno nuevo', tg_table_name
      using errcode = 'insufficient_privilege',
            hint = 'Técnico 8.3.4: las evidencias y los documentos firmados se preservan como se guardaron';
  end if;
  return new;
end;
$$;

-- Una versión firmada no se modifica: corregir el documento es agregar la versión siguiente (REQ-SUC-010). Una
-- versión sin firmas se puede completar, pero nunca cambia de documento ni de número.
create function sucesos.version_firmada_inmutable() returns trigger
language plpgsql as $$
begin
  if (new.documento_id, new.numero) is distinct from (old.documento_id, old.numero) then
    raise exception 'sucesos.%: una versión no cambia de documento ni de número', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  if (to_jsonb(new) - 'conservar_hasta' - 'actualizado_en') is distinct from
        (to_jsonb(old) - 'conservar_hasta' - 'actualizado_en')
      and exists (select 1 from sucesos.firmas_de_documento f where f.version_id = old.id) then
    raise exception 'sucesos.%: la versión % está firmada y no se modifica; corregí con una versión nueva',
        tg_table_name, old.numero
      using errcode = 'insufficient_privilege',
            hint = 'La versión anterior queda con sus firmas; la nueva se firma de nuevo';
  end if;
  return new;
end;
$$;

-- Las versiones de un documento son 1, 2, 3…: sin saltos. El bloqueo del documento ordena las altas concurrentes.
create function sucesos.version_consecutiva() returns trigger
language plpgsql as $$
declare
  ultima integer;
begin
  perform 1 from sucesos.documentos_del_suceso where id = new.documento_id for update;
  select coalesce(max(numero), 0) into ultima from sucesos.versiones_de_documento where documento_id = new.documento_id;
  if new.numero <> ultima + 1 then
    raise exception 'sucesos.%: las versiones son consecutivas: la siguiente de % es la %, no la %', tg_table_name,
        new.documento_id, ultima + 1, new.numero
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- Se firma la versión vigente y la firma guarda la huella de lo que firmó. Los bloqueos ordenan la firma con una
-- edición de la versión (que no ve todavía esta firma) y con el alta de la versión siguiente (que bloquea el
-- documento): la que llega segunda vuelve a leer y, si la otra cambió algo, se rechaza.
create function sucesos.firma_sobre_version_vigente() returns trigger
language plpgsql as $$
declare
  v record;
begin
  select documento_id, numero, huella into v from sucesos.versiones_de_documento where id = new.version_id for share;
  if not found then
    return new; -- La clave foránea lo rechaza.
  end if;
  perform 1 from sucesos.documentos_del_suceso where id = v.documento_id for share;
  if exists (select 1 from sucesos.versiones_de_documento
              where documento_id = v.documento_id and numero > v.numero) then
    raise exception 'sucesos.%: la versión % del documento % no es la vigente: se firma la última', tg_table_name,
        v.numero, v.documento_id
      using errcode = 'check_violation';
  end if;
  if new.huella <> v.huella then
    raise exception 'sucesos.%: la huella de la firma no coincide con la de la versión firmada', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

do $$
declare
  tabla text;
begin
  foreach tabla in array array['expedientes_del_suceso', 'documentos_del_suceso', 'versiones_de_documento',
      'firmas_de_documento', 'medidas_del_suceso', 'evidencias_del_suceso'] loop
    execute format('create trigger rechazar_borrado before delete on sucesos.%I
      for each row execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger rechazar_truncate before truncate on sucesos.%I
      for each statement execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger conservacion_no_se_acorta before update of conservar_hasta on sucesos.%I
      for each row execute function sucesos.conservacion_no_se_acorta()', tabla);
    execute format('create trigger suceso_inmutable before update of suceso_id on sucesos.%I
      for each row execute function sucesos.suceso_inmutable()', tabla);
  end loop;
  foreach tabla in array array['documentos_del_suceso', 'firmas_de_documento', 'evidencias_del_suceso'] loop
    execute format('create trigger rechazar_cambio before update on sucesos.%I
      for each row execute function sucesos.rechazar_cambio()', tabla);
  end loop;
end;
$$;

create trigger version_firmada_inmutable before update on versiones_de_documento
  for each row execute function sucesos.version_firmada_inmutable();
create trigger version_consecutiva before insert on versiones_de_documento
  for each row execute function sucesos.version_consecutiva();
create trigger firma_sobre_version_vigente before insert on firmas_de_documento
  for each row execute function sucesos.firma_sobre_version_vigente();

-- La aplicación (crm_app, ADR 0011) lee, agrega y edita; nunca borra. En documentos, firmas, evidencias y versiones
-- firmadas el único UPDATE que pasa es extender la conservación.
select plataforma.otorgar_a_app('expedientes_del_suceso', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('documentos_del_suceso', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('versiones_de_documento', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('firmas_de_documento', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('medidas_del_suceso', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('evidencias_del_suceso', array['select', 'insert', 'update']);
