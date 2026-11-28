-- Procedimiento de solicitud de acceso y convenio de circulación modelo, versionados ante la AR (REQ-ACC-002 y
-- REQ-ACC-003; contrato 5.2.1 inc. 5, 7.2.3.1 y 7.2.3.2; técnico 2.1.1.8, 5.4.1 y 5.4.2.3; anexo IV 5.5).
--
-- Los dos documentos son únicos de la concesión (no por operador ni por línea): cada versión lleva `empresa_id` (la
-- concesionaria que la registró), su número correlativo por documento y su estado: borrador → presentada (fecha y
-- constancia de la presentación ante la AR) → aprobada (fecha y acto de aprobación) → reemplazada. Hay a lo sumo una
-- versión aprobada y una presentada por documento; un cambio es una versión nueva que no rige hasta su aprobación. El
-- contenido de una versión no cambia nunca.
--
-- Técnico 5.4.2.3: la AR se expide sobre el convenio modelo en 15 días hábiles; si no, se firma con el presentado. El
-- último día de ese plazo se guarda al presentar (`silencio_vence_el`, calendario administrativo de `@crm/plazos`).
--
-- Cada solicitud guarda la versión del procedimiento con la que se tramitó; cada convenio, la versión del modelo que
-- usa. Un convenio firmado con una versión no aprobada se ajusta con una adenda al modelo que se apruebe (`adendas`).

create table versiones (
  id text primary key check (id ~ '^ver_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  documento text not null check (documento in ('procedimiento', 'convenio_modelo')),
  numero integer not null check (numero >= 1),
  titulo text not null check (btrim(titulo) <> '' and length(titulo) <= 4000),
  -- Dónde está el texto (expediente, archivo o enlace): el texto con efecto legal lo aprueba una persona.
  referencia text not null check (btrim(referencia) <> '' and length(referencia) <= 4000),
  cambios text check (cambios is null or length(cambios) <= 4000),
  estado text not null default 'borrador' check (estado in ('borrador', 'presentada', 'aprobada', 'reemplazada')),
  presentada_el date,
  constancia_de_presentacion text check (
    constancia_de_presentacion is null or (btrim(constancia_de_presentacion) <> ''
      and length(constancia_de_presentacion) <= 4000)
  ),
  presentada_por text,
  silencio_vence_el date,
  aprobada_el date,
  acto_de_aprobacion text check (
    acto_de_aprobacion is null or (btrim(acto_de_aprobacion) <> '' and length(acto_de_aprobacion) <= 4000)
  ),
  aprobada_por text,
  reemplazada_en timestamptz,
  reemplazada_por text references versiones (id),
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint un_numero_por_documento unique (empresa_id, documento, numero),
  constraint presentacion_completa check (
    (presentada_el is null) = (constancia_de_presentacion is null)
    and (presentada_el is null) = (presentada_por is null)
  ),
  constraint aprobacion_completa check (
    (aprobada_el is null) = (acto_de_aprobacion is null)
    and (aprobada_el is null) = (aprobada_por is null)
    and (aprobada_el is null or (presentada_el is not null and aprobada_el >= presentada_el))
  ),
  constraint reemplazo_completo check ((reemplazada_en is null) = (reemplazada_por is null)),
  -- Solo el modelo tiene el silencio de 15 DH, y lo tiene desde que se presenta.
  constraint silencio_del_modelo check (
    (silencio_vence_el is not null) = (documento = 'convenio_modelo' and presentada_el is not null)
    and (silencio_vence_el is null or silencio_vence_el > presentada_el)
  ),
  constraint datos_del_estado check (
    (estado = 'borrador' and presentada_el is null and aprobada_el is null and reemplazada_en is null)
    or (estado = 'presentada' and presentada_el is not null and aprobada_el is null and reemplazada_en is null)
    or (estado = 'aprobada' and aprobada_el is not null and reemplazada_en is null)
    or (estado = 'reemplazada' and presentada_el is not null and reemplazada_en is not null)
  )
);

-- A lo sumo una versión aprobada vigente y una presentada pendiente por documento.
create unique index una_aprobada_por_documento on versiones (empresa_id, documento) where estado = 'aprobada';
create unique index una_presentada_por_documento on versiones (empresa_id, documento) where estado = 'presentada';
create index versiones_por_empresa on versiones (empresa_id);

-- El contenido de una versión no cambia, los datos de la presentación, la aprobación y el reemplazo se ponen una
-- sola vez y el estado solo avanza.
create function acceso.version_inmutable() returns trigger
language plpgsql as $$
begin
  if (new.id, new.empresa_id, new.documento, new.numero, new.titulo, new.referencia, new.cambios, new.registrado_por,
      new.registrado_en)
     is distinct from
     (old.id, old.empresa_id, old.documento, old.numero, old.titulo, old.referencia, old.cambios, old.registrado_por,
      old.registrado_en) then
    raise exception 'acceso.versiones: el contenido de la versión % no cambia; un cambio es una versión nueva', old.id
      using errcode = 'insufficient_privilege';
  end if;
  if new.conservar_hasta < old.conservar_hasta then
    raise exception 'acceso.versiones: la conservación de la versión % no se acorta', old.id
      using errcode = 'insufficient_privilege';
  end if;
  if (old.presentada_el is not null and (new.presentada_el, new.constancia_de_presentacion, new.presentada_por,
        new.silencio_vence_el) is distinct from (old.presentada_el, old.constancia_de_presentacion, old.presentada_por,
        old.silencio_vence_el))
     or (old.aprobada_el is not null and (new.aprobada_el, new.acto_de_aprobacion, new.aprobada_por)
        is distinct from (old.aprobada_el, old.acto_de_aprobacion, old.aprobada_por))
     or (old.reemplazada_en is not null and (new.reemplazada_en, new.reemplazada_por)
        is distinct from (old.reemplazada_en, old.reemplazada_por)) then
    raise exception 'acceso.versiones: la presentación, la aprobación y el reemplazo de la versión % no cambian', old.id
      using errcode = 'insufficient_privilege';
  end if;
  if new.estado is distinct from old.estado and (old.estado, new.estado) not in (
    ('borrador', 'presentada'), ('presentada', 'aprobada'), ('presentada', 'reemplazada'), ('aprobada', 'reemplazada')
  ) then
    raise exception 'acceso.versiones: la versión % no pasa de % a %', old.id, old.estado, new.estado
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger rechazar_borrado before delete on versiones
  for each row execute function acceso.rechazar_borrado();
create trigger rechazar_truncate before truncate on versiones
  for each statement execute function acceso.rechazar_borrado();
create trigger version_inmutable before update on versiones
  for each row execute function acceso.version_inmutable();

-- Cada solicitud guarda la versión aprobada del procedimiento con la que se tramitó (null: no había ninguna).
alter table solicitudes add column procedimiento_version_id text references versiones (id);

-- El convenio se registra con una versión existente del modelo. Los convenios anteriores a esta migración guardaban
-- solo el texto de `modelo_version`: la restricción rige para los nuevos (`not valid`).
alter table convenios add column modelo_version_id text references versiones (id);
alter table convenios add constraint modelo_versionado check (modelo_version_id is not null) not valid;
create index convenios_por_modelo on convenios (modelo_version_id);
alter table convenios add constraint convenio_y_alcance unique (id, operador_empresa_id, linea);

-- Adenda que ajusta un convenio firmado con una versión no aprobada al modelo aprobado (técnico 5.4.2.3).
create table adendas (
  id text primary key check (id ~ '^ade_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  operador_empresa_id text not null,
  linea text not null,
  convenio_id text not null,
  modelo_version_id text not null references versiones (id),
  firmada_el date not null,
  referencia text not null check (btrim(referencia) <> '' and length(referencia) <= 4000),
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  -- La adenda repite la empresa del operador y la línea de su convenio, y la base no deja declarar otras.
  constraint adenda_del_convenio foreign key (convenio_id, operador_empresa_id, linea)
    references convenios (id, operador_empresa_id, linea)
);

create index adendas_por_convenio on adendas (convenio_id);
create index adendas_por_alcance on adendas (operador_empresa_id, linea);
create index adendas_por_empresa on adendas (empresa_id);

create trigger rechazar_borrado before delete on adendas
  for each row execute function acceso.rechazar_borrado();
create trigger rechazar_truncate before truncate on adendas
  for each statement execute function acceso.rechazar_borrado();
create trigger rechazar_cambio before update on adendas
  for each row execute function acceso.rechazar_cambio();

select plataforma.otorgar_a_app('versiones', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('adendas', array['select', 'insert']);
