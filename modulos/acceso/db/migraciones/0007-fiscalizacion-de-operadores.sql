-- Fiscalización continua de los operadores y su material rodante (REQ-ACC-020 y REQ-ACC-021; contrato 7.2.6.1 a 7.2.6.3;
-- técnico 5.4.3.1, 5.6.1 a 5.6.4 y 27.8.2).
--
-- Una evidencia acredita una condición de un operador o de una de sus unidades. Nace «presentada»; el concesionario la
-- acepta o la rechaza, y una aceptada se puede revocar. Nada de lo demás cambia. Que el operador sea apto se calcula de sus
-- evidencias; `aptitudes` guarda cada cambio, que es lo que se publica.
--
-- Datos de personas (Ley 25.326): una evidencia puede ser la licencia de un conductor. La tabla no guarda nombres,
-- documentos ni números de licencia: solo qué condición acredita, hasta cuándo y qué cargo la sigue. El archivo va al
-- almacén; su huella, el responsable y los motivos son `reservado`.
--
-- Todas llevan `empresa_id` y, si son de un operador, `operador_empresa_id` y `linea` (contrato 7.2.10.2), no admiten DELETE
-- ni TRUNCATE y llevan `conservar_hasta` (contrato 24.3.3). Agrega tablas; de las existentes solo suma una clave única.

alter table operadores add constraint operador_con_su_alcance unique (id, operador_empresa_id, linea);

-- Técnico 5.6.4: la lista de condiciones es enunciativa; el concesionario puede exigir otras acreditaciones a todos.
create table acreditaciones (
  id text primary key check (id ~ '^acr_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  -- Con este código se presenta la evidencia. No se repite ni después de retirarla.
  codigo text not null unique check (codigo ~ '^[a-z0-9][a-z0-9-]*$' and length(codigo) <= 60),
  descripcion text not null check (btrim(descripcion) <> '' and length(descripcion) <= 4000),
  exigible_desde date not null,
  retirada_en timestamptz,
  retirada_por text,
  motivo_del_retiro text check (motivo_del_retiro is null or length(motivo_del_retiro) <= 4000),
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null,
  constraint retiro_completo check (
    (retirada_en is null) = (retirada_por is null) and (retirada_en is null) = (motivo_del_retiro is null)
  )
);

create table unidades (
  id text primary key check (id ~ '^uni_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  operador_empresa_id text not null,
  linea text not null,
  operador_id text not null,
  identificacion text not null check (identificacion ~ '^[A-Z0-9][A-Z0-9 ./-]*$' and length(identificacion) <= 40),
  tipo text not null check (tipo in ('locomotora', 'vagon', 'coche', 'otro')),
  tara_kg integer not null check (tara_kg > 0),
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null,
  constraint una_unidad_por_operador unique (operador_id, identificacion),
  constraint unidad_de_su_operador unique (id, operador_id),
  constraint unidad_con_su_alcance unique (id, operador_empresa_id, linea),
  constraint unidad_del_operador foreign key (operador_id, operador_empresa_id, linea)
    references operadores (id, operador_empresa_id, linea)
);

-- El archivo se anota y se confirma ANTES de subirlo: el almacén no deja borrar, y si lo que sigue falla queda algo que lo
-- nombra. Una carga sin la evidencia de su mismo id es un archivo que no se llegó a usar; reintentar lo mismo la retoma.
create table cargas_de_evidencias (
  id text primary key check (id ~ '^evi_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  operador_empresa_id text not null,
  linea text not null,
  operador_id text not null,
  unidad_id text,
  condicion text not null check (condicion ~ '^[a-z0-9][a-z0-9-]*$' and length(condicion) <= 60),
  clave text not null unique check (btrim(clave) <> '' and length(clave) <= 512),
  tipo text not null check (btrim(tipo) <> '' and length(tipo) <= 100),
  tamano bigint not null check (tamano > 0),
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  -- 32 bytes al azar: la auditoría lleva el compromiso de la huella con esta sal (`src/dominio/compromisoDeHuellas.ts`).
  sal text not null unique check (sal ~ '^[0-9a-f]{64}$'),
  -- Entró con el tope de cargas alcanzado, por el cupo de quien renueva una condición o acredita una nueva (`src/dominio/limiteDeCargas.ts`).
  por_renovacion boolean not null,
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null,
  constraint carga_del_operador foreign key (operador_id, operador_empresa_id, linea)
    references operadores (id, operador_empresa_id, linea),
  constraint carga_de_la_unidad foreign key (unidad_id, operador_id) references unidades (id, operador_id)
);
create index cargas_de_evidencias_para_retomar on cargas_de_evidencias (registrado_por, huella);
-- Los topes de cargas: por persona, por operador y por condición que se renueva.
create index cargas_de_evidencias_por_persona on cargas_de_evidencias (registrado_por, registrado_en desc);
create index cargas_de_evidencias_por_operador on cargas_de_evidencias (operador_empresa_id, registrado_en desc);
create index cargas_de_evidencias_por_renovacion on cargas_de_evidencias (operador_id, condicion, registrado_en desc)
  where por_renovacion;

create table evidencias (
  id text primary key references cargas_de_evidencias (id),
  empresa_id text not null check (empresa_id <> ''),
  operador_empresa_id text not null,
  linea text not null,
  operador_id text not null,
  -- Null: es una condición del operador (técnico 5.6.3). Si no, de esa unidad (técnico 5.4.3.1).
  unidad_id text,
  condicion text not null check (condicion ~ '^[a-z0-9][a-z0-9-]*$' and length(condicion) <= 60),
  vence_el date,
  responsable text not null check (btrim(responsable) <> '' and length(responsable) <= 4000),
  version_archivo text not null check (btrim(version_archivo) <> ''),
  estado text not null default 'presentada' check (estado in ('presentada', 'aceptada', 'rechazada', 'revocada')),
  presentada_en timestamptz not null,
  resuelta_en timestamptz,
  resuelta_por text,
  motivo_del_rechazo text check (length(motivo_del_rechazo) <= 4000),
  revocada_en timestamptz,
  revocada_por text,
  motivo_de_la_revocacion text check (length(motivo_de_la_revocacion) <= 4000),
  conservar_hasta date not null,
  registrado_por text not null,
  constraint evidencia_del_operador foreign key (operador_id, operador_empresa_id, linea)
    references operadores (id, operador_empresa_id, linea),
  constraint evidencia_de_la_unidad foreign key (unidad_id, operador_id) references unidades (id, operador_id),
  constraint vencimiento_obligatorio check (
    vence_el is not null or (unidad_id is not null and condicion <> 'habilitacion')
  ),
  constraint resolucion_completa check (
    (estado = 'presentada') = (resuelta_en is null) and (resuelta_en is null) = (resuelta_por is null)
    and (estado = 'rechazada') = (motivo_del_rechazo is not null)
  ),
  constraint revocacion_completa check (
    (estado = 'revocada') = (revocada_en is not null) and (revocada_en is null) = (revocada_por is null)
    and (revocada_en is null) = (motivo_de_la_revocacion is null)
  )
);
create index evidencias_por_operador on evidencias (operador_id, id);
create index evidencias_por_unidad on evidencias (unidad_id, id);

create function acceso.evidencia_inmutable() returns trigger
language plpgsql as $$
begin
  if (new.id, new.operador_id, new.unidad_id, new.condicion, new.vence_el, new.responsable, new.version_archivo,
      new.presentada_en, new.conservar_hasta, new.registrado_por)
     is distinct from
     (old.id, old.operador_id, old.unidad_id, old.condicion, old.vence_el, old.responsable, old.version_archivo,
      old.presentada_en, old.conservar_hasta, old.registrado_por)
     or not ((old.estado = 'presentada' and new.estado in ('aceptada', 'rechazada'))
       or (old.estado = 'aceptada' and new.estado = 'revocada'
           and (new.resuelta_en, new.resuelta_por) is not distinct from (old.resuelta_en, old.resuelta_por))) then
    raise exception 'acceso.evidencias: la evidencia % no cambia; una corrección es otra evidencia', old.id
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
create trigger evidencia_inmutable before update on evidencias
  for each row execute function acceso.evidencia_inmutable();

-- Cada vez que cambia si un operador es apto, o por qué no lo es. La vigente es la de mayor número.
create table aptitudes (
  id text primary key check (id ~ '^apt_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  operador_empresa_id text not null,
  linea text not null,
  operador_id text not null,
  numero integer not null check (numero >= 1),
  apto boolean not null,
  -- Desde cuándo es apto, o no lo es, y cuándo lo supo el sistema: la multa es por circular incumpliendo (anexo IV 5.2).
  desde timestamptz not null,
  detectada_en timestamptz not null,
  -- `[{ "condicion", "causa" }]`: códigos, sin textos escritos a mano.
  faltas jsonb not null check (jsonb_typeof(faltas) = 'array' and apto = (faltas = '[]'::jsonb)),
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null,
  constraint se_detecta_despues check (detectada_en >= desde),
  constraint una_aptitud_por_numero unique (operador_id, numero),
  constraint aptitud_del_operador foreign key (operador_id, operador_empresa_id, linea)
    references operadores (id, operador_empresa_id, linea)
);

-- El aviso de los 30 días: uno por evidencia, o sea por operador, condición y vencimiento.
create table avisos_de_vencimiento (
  id text primary key check (id ~ '^avi_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  operador_empresa_id text not null,
  linea text not null,
  operador_id text not null,
  evidencia_id text not null constraint un_aviso_por_evidencia unique references evidencias (id),
  vence_el date not null,
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null,
  constraint aviso_del_operador foreign key (operador_id, operador_empresa_id, linea)
    references operadores (id, operador_empresa_id, linea)
);

-- Técnico 27.8.2: el diámetro mínimo que se exige. El pliego no trae el número: lo configura el concesionario con su norma.
create table diametros_minimos (
  id text primary key check (id ~ '^dmi_[0-9a-f-]{36}$'),
  -- El orden en que se registraron, para desempatar dos de la misma fecha.
  secuencia bigint generated always as identity,
  empresa_id text not null check (empresa_id <> ''),
  tipo text not null check (tipo in ('locomotora', 'vagon', 'coche', 'otro')),
  minimo_mm numeric(5, 1) not null check (minimo_mm > 0),
  fundamento text not null check (btrim(fundamento) <> '' and length(fundamento) <= 4000),
  rige_desde date not null,
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null
);
create index diametros_minimos_por_tipo on diametros_minimos (tipo, rige_desde desc, secuencia desc);

create table mediciones_de_rueda (
  id text primary key check (id ~ '^med_[0-9a-f-]{36}$'),
  secuencia bigint generated always as identity,
  empresa_id text not null check (empresa_id <> ''),
  operador_empresa_id text not null,
  linea text not null,
  unidad_id text not null,
  diametro_mm numeric(5, 1) not null check (diametro_mm > 0),
  medida_el date not null,
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null,
  constraint medicion_de_la_unidad foreign key (unidad_id, operador_empresa_id, linea)
    references unidades (id, operador_empresa_id, linea)
);
create index mediciones_de_rueda_por_unidad on mediciones_de_rueda (unidad_id, medida_el desc, secuencia desc);

-- Lo que informa STC de la terminal de cada locomotora (`stc.terminal.compatibilidad`, ADR 0009 §3). Puede llegar antes que
-- la unidad: se cruzan por la empresa del operador y la identificación. El evento no trae línea. Cuál vale lo decide una sola
-- consulta (`src/aplicacion/materialRodante.ts`): el último compatible, si es posterior a todos los incompatibles por la fecha
-- de la verificación y por la de recepción; si no, el último incompatible. Un compatible con fecha futura, además, deja de valer
-- cuando llega otra verificación (una `secuencia` mayor).
create table compatibilidades_de_stc (
  id text primary key check (id ~ '^cst_[0-9a-f-]{36}$'),
  secuencia bigint generated always as identity,
  empresa_id text not null check (empresa_id <> ''),
  operador_empresa_id text not null check (btrim(operador_empresa_id) <> ''),
  locomotora text not null check (btrim(locomotora) <> ''),
  identificador text not null check (btrim(identificador) <> ''),
  version_de_la_terminal text not null check (btrim(version_de_la_terminal) <> ''),
  compatible boolean not null,
  verificada_en timestamptz not null,
  evento_id text not null unique,
  conservar_hasta date not null,
  registrado_en timestamptz not null
);
create index compatibilidades_de_stc_por_locomotora
  on compatibilidades_de_stc (operador_empresa_id, locomotora, compatible desc, least(verificada_en, registrado_en) desc, secuencia desc);

do $$
declare
  tabla text;
begin
  foreach tabla in array array['acreditaciones', 'unidades', 'cargas_de_evidencias', 'evidencias', 'aptitudes',
    'avisos_de_vencimiento', 'diametros_minimos', 'mediciones_de_rueda', 'compatibilidades_de_stc'] loop
    execute format('create index %I on %I (empresa_id)', tabla || '_por_empresa', tabla);
    execute format('create trigger rechazar_borrado before delete on %I
      for each row execute function acceso.rechazar_borrado()', tabla);
    execute format('create trigger rechazar_truncate before truncate on %I
      for each statement execute function acceso.rechazar_borrado()', tabla);
  end loop;
  foreach tabla in array array['unidades', 'cargas_de_evidencias', 'evidencias', 'aptitudes', 'avisos_de_vencimiento',
    'mediciones_de_rueda'] loop
    execute format('create index %I on %I (operador_empresa_id, linea)', tabla || '_por_alcance', tabla);
  end loop;
  foreach tabla in array array['cargas_de_evidencias', 'aptitudes', 'avisos_de_vencimiento', 'diametros_minimos',
    'mediciones_de_rueda', 'compatibilidades_de_stc'] loop
    execute format('create trigger rechazar_cambio before update on %I
      for each row execute function acceso.rechazar_cambio()', tabla);
  end loop;
  foreach tabla in array array['unidades', 'evidencias'] loop
    execute format('create trigger empresas_inmutables before update on %I
      for each row execute function acceso.empresas_inmutables()', tabla);
  end loop;
end $$;

-- De una unidad solo se corrigen el tipo y la tara, con la versión de a uno. Se compara la fila entera, así que una columna
-- que se agregue después tampoco cambia, salvo que se diga acá.
create function acceso.unidad_inmutable() returns trigger
language plpgsql as $$
begin
  if new.version is distinct from old.version + 1
     or to_jsonb(new) - array['tipo', 'tara_kg', 'version'] is distinct from
        to_jsonb(old) - array['tipo', 'tara_kg', 'version'] then
    raise exception 'acceso.unidades: de la unidad % solo cambian el tipo y la tara, con su versión de a uno', old.id
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
create trigger unidad_inmutable before update on unidades
  for each row execute function acceso.unidad_inmutable();

-- De una acreditación solo cambia su retiro, una vez.
create function acceso.acreditacion_inmutable() returns trigger
language plpgsql as $$
begin
  if old.retirada_en is not null or (new.id, new.empresa_id, new.codigo, new.descripcion, new.exigible_desde,
      new.conservar_hasta, new.registrado_por, new.registrado_en)
     is distinct from (old.id, old.empresa_id, old.codigo, old.descripcion, old.exigible_desde,
      old.conservar_hasta, old.registrado_por, old.registrado_en) then
    raise exception 'acceso.acreditaciones: de la acreditación % solo cambia su retiro, una vez', old.id
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
create trigger acreditacion_inmutable before update on acreditaciones
  for each row execute function acceso.acreditacion_inmutable();

-- Ley 25.326: lo que no sale en una exportación sin los datos reservados.
comment on column evidencias.responsable is 'reservado: puede nombrar a una persona (Ley 25.326)';
comment on column evidencias.motivo_del_rechazo is 'reservado: puede nombrar a una persona (Ley 25.326)';
comment on column evidencias.motivo_de_la_revocacion is 'reservado: puede nombrar a una persona (Ley 25.326)';
comment on column cargas_de_evidencias.huella is
  'reservado: identifica un archivo que puede ser la licencia de una persona (Ley 25.326)';
comment on column cargas_de_evidencias.sal is
  'reservado: con ella se prueba qué archivo es el del compromiso de la auditoría (Ley 25.326)';

-- ADR 0011: la aplicación (y el worker, que hereda de ella) lee y agrega; cambia solo lo que tiene un estado.
select plataforma.otorgar_a_app(t::regclass, array['select', 'insert', 'update'])
  from unnest(array['acreditaciones', 'unidades', 'evidencias']) t;
select plataforma.otorgar_a_app(t::regclass, array['select', 'insert'])
  from unnest(array['cargas_de_evidencias', 'aptitudes', 'avisos_de_vencimiento', 'diametros_minimos',
    'mediciones_de_rueda', 'compatibilidades_de_stc']) t;
