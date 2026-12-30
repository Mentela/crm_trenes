-- Correcciones del tipo, de los límites de patio y de la posición de una estación (T1-420; REQ-RED-012 y REQ-RED-033).
--
-- `puntos_de_la_red` y `coordenadas_de_puntos` guardan lo que se cargó y no se pisan (0009; contrato 24.3.3). Cada
-- corrección se agrega acá, con la regla de las de un paso a nivel y una obra de arte (0021 y 0025): lo que vale a una fecha
-- es la corrección con el inicio más cercano a esa fecha sin pasarla; con el mismo inicio, la última registrada; sin
-- ninguna, lo cargado. Se leen con `atributosALaFecha` y `posicionALaFecha` (`aplicacion/datosDeEstacion.ts`).
--
-- El tipo y los límites van en la misma fila, a diferencia de aquellas, que van por campo: así la base exige que un patio
-- tenga siempre los dos y los demás ninguno (reglamento operativo art. 14). Que el km del patio quede entre ellos lo
-- controla el caso de uso, porque el km es de `red.km_de_estaciones` (ADR 0009 §1).
-- Sin claves foráneas, como el resto del esquema: así su TRUNCATE sigue llegando a `rechazar_borrado()`.

create table correcciones_de_puntos (
  id bigint generated always as identity primary key,
  -- El id de `red.estaciones`.
  estacion_id bigint not null,
  caso text not null check (caso in ('mal-cargado', 'cambio')),
  tipo_anterior text not null check (tipo_anterior in ('estacion', 'apeadero', 'puerto', 'patio')),
  patio_km_inicio_anterior numeric(9, 3),
  patio_km_fin_anterior numeric(9, 3),
  tipo text not null check (tipo in ('estacion', 'apeadero', 'puerto', 'patio')),
  patio_km_inicio numeric(9, 3),
  patio_km_fin numeric(9, 3),
  vigente_desde date not null,
  cambio_id bigint not null,
  registrado_en timestamptz not null default now(),
  constraint correcciones_de_puntos_limites_de_patio check (
    case when tipo = 'patio'
      then patio_km_inicio is not null and patio_km_fin is not null and patio_km_inicio <> patio_km_fin
      else patio_km_inicio is null and patio_km_fin is null
    end
  ),
  constraint correcciones_de_puntos_limites_anteriores check (
    case when tipo_anterior = 'patio'
      then patio_km_inicio_anterior is not null and patio_km_fin_anterior is not null
      else patio_km_inicio_anterior is null and patio_km_fin_anterior is null
    end
  ),
  constraint correcciones_de_puntos_cambia check (
    row(tipo_anterior, patio_km_inicio_anterior, patio_km_fin_anterior)
      is distinct from row(tipo, patio_km_inicio, patio_km_fin)
  )
);

comment on table correcciones_de_puntos is
  'Correcciones del tipo y de los límites de patio de cada estación, con lo que decía antes (REQ-RED-012; REQ-RED-033)';
comment on column correcciones_de_puntos.cambio_id is
  'El cambio que la respalda (tabla cambios): motivo, autor y si es retroactiva';

create index correcciones_de_puntos_por_estacion
  on correcciones_de_puntos (estacion_id, vigente_desde desc, id desc);

create table correcciones_de_posiciones (
  id bigint generated always as identity primary key,
  -- El id de `red.estaciones`.
  estacion_id bigint not null,
  caso text not null check (caso in ('mal-cargado', 'cambio')),
  -- Sin posición, `null`.
  latitud_anterior numeric(8, 6),
  longitud_anterior numeric(9, 6),
  -- Como la escribió quien corrige, en grados, minutos y segundos, y en grados decimales (WGS 84), como en el anexo 2.
  latitud_original text check (btrim(latitud_original) <> ''),
  longitud_original text check (btrim(longitud_original) <> ''),
  latitud numeric(8, 6) check (latitud between -90 and 90),
  longitud numeric(9, 6) check (longitud between -180 and 180),
  vigente_desde date not null,
  cambio_id bigint not null,
  registrado_en timestamptz not null default now(),
  constraint correcciones_de_posiciones_entera check (
    num_nulls(latitud, longitud, latitud_original, longitud_original) in (0, 4)
    and num_nulls(latitud_anterior, longitud_anterior) in (0, 2)
  ),
  -- Sacarla es decir que nunca fue suya: no es algo que cambie un día.
  constraint correcciones_de_posiciones_sin_posicion check (latitud is not null or caso = 'mal-cargado'),
  constraint correcciones_de_posiciones_cambia check (
    row(latitud_anterior, longitud_anterior) is distinct from row(latitud, longitud)
  )
);

comment on table correcciones_de_posiciones is
  'Correcciones de la posición de cada estación, con la que tenía antes (REQ-RED-012; REQ-RED-033)';
comment on column correcciones_de_posiciones.cambio_id is
  'El cambio que la respalda (tabla cambios): motivo, autor y si es retroactiva';

create index correcciones_de_posiciones_por_estacion
  on correcciones_de_posiciones (estacion_id, vigente_desde desc, id desc);

create trigger rechazar_borrado before delete on correcciones_de_puntos
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on correcciones_de_puntos
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on correcciones_de_puntos
  for each row execute function red_ferroviaria.proteger_historia('pisar');

create trigger rechazar_borrado before delete on correcciones_de_posiciones
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on correcciones_de_posiciones
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on correcciones_de_posiciones
  for each row execute function red_ferroviaria.proteger_historia('pisar');

-- ADR 0011: la aplicación lee y agrega; nunca borra ni cambia.
select plataforma.otorgar_a_app('correcciones_de_puntos', array['select', 'insert']);
select plataforma.otorgar_a_app('correcciones_de_posiciones', array['select', 'insert']);
