-- El RTV que decide la velocidad máxima y la carga por eje, y las precauciones de los boletines de vía (T2-01; REQ-RED-010;
-- técnico 25.3.7.9, 26.5.2 y anexo III; anexo IV 5.2; ADR 0009 §3 y ADR 0012).
--
-- Los valores permanentes siguen en `segmentos_de_capa` (capas `velocidad` y `carga-por-eje`): acá no hay una segunda tabla
-- de valores. `decisiones_del_rtv` agrega quién decidió cada cambio, unido por `cambio_id` a la fila de `cambios` que ya
-- tiene la fecha, el fundamento y el acto que autoriza una suba. Lo cargado antes, y lo importado del anexo III, no tiene
-- RTV: se lee «sin dato». `alcances_de_decisiones_del_rtv` dice en qué km, vía y días un valor empezó a regir por una
-- corrección que no lo cambió: ahí lo decidió quien la hizo, y no quien había puesto el valor en los demás.
--
-- Agrega tablas y motivos de rechazo: no cambia ninguna fila que ya exista. Sin claves foráneas, como el resto del esquema:
-- así su TRUNCATE sigue llegando a `rechazar_borrado()`. La red no es de una empresa (ADR 0009 §2): se ubica por línea y ramal.

create table decisiones_del_rtv (
  id text primary key check (id ~ '^rtv_[0-9a-f-]{36}$'),
  cambio_id bigint not null,
  linea text not null check (btrim(linea) <> ''),
  -- `null` si el cambio es de una importación de toda la línea (`correccion-del-inicio`).
  ramal text check (btrim(ramal) <> ''),
  nombre text not null check (btrim(nombre) <> ''),
  cargo text not null check (btrim(cargo) <> ''),
  -- La empresa de quien cargó la decisión: un subcontratista ve las de la suya.
  empresa text not null check (btrim(empresa) <> ''),
  registrado_en timestamptz not null default now(),
  constraint decisiones_del_rtv_una_por_cambio unique (cambio_id)
);

comment on table decisiones_del_rtv is
  'El Responsable Técnico de Vía que decidió cada cambio de velocidad máxima o de carga por eje (REQ-RED-010)';
comment on column decisiones_del_rtv.nombre is
  'reservado: nombre del RTV (Ley 25.326)';
comment on column decisiones_del_rtv.cargo is
  'reservado: con la línea y la fecha, el cargo dice quién es (Ley 25.326)';

create index decisiones_del_rtv_por_ramal on decisiones_del_rtv (linea, ramal);

create trigger rechazar_edicion before update on decisiones_del_rtv
  for each row execute function red_ferroviaria.rechazar_edicion();
create trigger rechazar_borrado before delete on decisiones_del_rtv
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on decisiones_del_rtv
  for each statement execute function red_ferroviaria.rechazar_borrado();

create table alcances_de_decisiones_del_rtv (
  id bigint generated always as identity primary key,
  cambio_id bigint not null,
  linea text not null check (btrim(linea) <> ''),
  ramal text not null check (btrim(ramal) <> ''),
  capa text not null check (capa in ('velocidad', 'carga-por-eje')),
  via text not null check (via in ('unica', 'ascendente', 'descendente')),
  -- En las progresivas de `vigente_desde` que se conocían al guardarlos: las de los tramos hasta `ultimo_tramo_id`.
  km_desde numeric(9, 3) not null,
  km_hasta numeric(9, 3) not null,
  vigente_desde date not null,
  vigente_hasta date,
  ultimo_tramo_id bigint not null,
  registrado_en timestamptz not null default now(),
  constraint alcances_de_decisiones_del_rtv_con_largo check (km_desde <> km_hasta),
  constraint alcances_de_decisiones_del_rtv_con_dias check (vigente_hasta is null or vigente_desde < vigente_hasta)
);

comment on table alcances_de_decisiones_del_rtv is
  'Dónde una corrección hizo regir un valor que ya estaba: en esos km, vía y días lo decidió ella (REQ-RED-010)';

create index alcances_de_decisiones_del_rtv_por_ramal on alcances_de_decisiones_del_rtv (ramal, capa, cambio_id);

create trigger rechazar_edicion before update on alcances_de_decisiones_del_rtv
  for each row execute function red_ferroviaria.rechazar_edicion();
create trigger rechazar_borrado before delete on alcances_de_decisiones_del_rtv
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on alcances_de_decisiones_del_rtv
  for each statement execute function red_ferroviaria.rechazar_borrado();

-- Los renglones de los boletines de vía que restringen la circulación (reglamento operativo art. 120). Es la copia que la red
-- arma con `boletines.restriccion.incluida`; el dueño del dato es boletines.
create table precauciones (
  renglon_id text primary key check (btrim(renglon_id) <> ''),
  boletin text not null check (btrim(boletin) <> ''),
  linea text not null,
  ramal text not null,
  -- En las progresivas del día de `rige_desde` que se conocían al guardarla: un corrimiento con fecha anterior que se registra
  -- después no las cambia (técnico 24.1.3). `ultimo_tramo_id` es la última versión de tramo del ramal en ese momento.
  km_desde numeric(9, 3) not null,
  km_hasta numeric(9, 3) not null,
  ultimo_tramo_id bigint not null,
  tipo text not null check (tipo in ('A', 'B')),
  -- El tipo A limita la velocidad, la carga máxima por eje (en toneladas) o las dos (REQ-BOL-017).
  velocidad numeric(6, 2),
  carga_por_eje numeric(5, 2) check (carga_por_eje > 0),
  seccion text,
  contacto text,
  rige_desde timestamptz not null,
  evento_id text not null unique,
  registrado_en timestamptz not null default now(),
  constraint precauciones_velocidad_del_tipo check (
    case when tipo = 'B' then velocidad is not null and velocidad = 0
         else coalesce(velocidad > 0, carga_por_eje is not null) end
  )
);

comment on table precauciones is
  'Precauciones de los boletines de vía: no cambian la velocidad permanente (REQ-RED-010)';
comment on column precauciones.contacto is
  'reservado: puede ser el nombre de quien está en la vía (Ley 25.326)';

create index precauciones_por_ramal on precauciones (ramal, rige_desde);

-- La exclusión puede llegar antes que la inclusión: se guarda igual, y ninguna de las dos espera a la otra.
create table exclusiones_de_precauciones (
  renglon_id text primary key check (btrim(renglon_id) <> ''),
  rige_desde timestamptz not null,
  evento_id text not null unique,
  registrado_en timestamptz not null default now()
);

comment on table exclusiones_de_precauciones is
  'Desde cuándo deja de regir cada precaución de un boletín de vía (REQ-RED-010)';

create trigger rechazar_edicion before update on precauciones
  for each row execute function red_ferroviaria.rechazar_edicion();
create trigger rechazar_borrado before delete on precauciones
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on precauciones
  for each statement execute function red_ferroviaria.rechazar_borrado();

create trigger rechazar_edicion before update on exclusiones_de_precauciones
  for each row execute function red_ferroviaria.rechazar_edicion();
create trigger rechazar_borrado before delete on exclusiones_de_precauciones
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on exclusiones_de_precauciones
  for each statement execute function red_ferroviaria.rechazar_borrado();

-- Los motivos del suscriptor nuevo se suman a los de 0013.
alter table mensajes_rechazados drop constraint mensajes_rechazados_motivo_check;
alter table mensajes_rechazados add constraint mensajes_rechazados_motivo_check check (motivo in (
  'no-valida', 'version-desconocida', 'sin-cruce', 'cruce-inexistente', 'cruce-de-otro-ramal', 'cruce-en-otro-km',
  'cruce-no-irregular', 'baja-rechazada', 'ramal-inexistente', 'renglon-repetido'
));

-- ADR 0011: la aplicación lee y agrega; no cambia ni borra.
select plataforma.otorgar_a_app('decisiones_del_rtv', array['select', 'insert']);
select plataforma.otorgar_a_app('alcances_de_decisiones_del_rtv', array['select', 'insert']);
select plataforma.otorgar_a_app('precauciones', array['select', 'insert']);
select plataforma.otorgar_a_app('exclusiones_de_precauciones', array['select', 'insert']);
