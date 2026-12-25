-- Correcciones del km y de los datos del anexo de un paso a nivel (T1-419; REQ-RED-013 y REQ-RED-033).
--
-- La fila de `pasos_a_nivel` guarda lo que se cargó y no se pisa (0010 y 0014; contrato 24.3.3). Cada corrección se
-- agrega acá, por campo, con lo que decía antes, el valor nuevo, desde cuándo vale y el cambio que la respalda (motivo,
-- autor y si es retroactiva). El valor de un campo a una fecha es el de la corrección con el inicio más cercano a esa
-- fecha sin pasarla; con el mismo inicio, la última registrada; sin ninguna, el de `pasos_a_nivel`. Por eso no hace
-- falta poner bajas:
--   - `mal-cargado`: vale desde el inicio de la versión equivocada, y la reemplaza entera;
--   - `cambio`: vale desde el día en que cambió, y lo anterior sigue como estaba.
-- Sin claves foráneas, como el resto del esquema: así su TRUNCATE sigue llegando a `rechazar_borrado()`.

create table correcciones_de_pasos_a_nivel (
  id bigint generated always as identity primary key,
  paso_a_nivel_id bigint not null,
  campo text not null check (campo in ('km', 'denominacion', 'provincia', 'tipo', 'caracter')),
  caso text not null check (caso in ('mal-cargado', 'cambio')),
  anterior text not null,
  valor text not null,
  vigente_desde date not null,
  cambio_id bigint not null,
  registrado_en timestamptz not null default now(),
  constraint correcciones_de_pasos_a_nivel_cambia check (anterior <> valor),
  -- Los mismos valores que admite `pasos_a_nivel`; el km, siempre a la milésima.
  constraint correcciones_de_pasos_a_nivel_valor check (
    case campo
      when 'km' then valor ~ '^-?\d{1,6}\.\d{3}$'
      when 'denominacion' then btrim(valor) <> ''
      when 'provincia' then valor ~ '^AR-[A-Z]$'
      when 'tipo' then valor in ('vehicular', 'peatonal')
      else valor in ('publico', 'particular')
    end
  )
);

comment on table correcciones_de_pasos_a_nivel is
  'Correcciones del km y de los datos del anexo de cada PaN, con lo que decía antes (REQ-RED-013; REQ-RED-033)';

create index correcciones_de_pasos_a_nivel_por_paso
  on correcciones_de_pasos_a_nivel (paso_a_nivel_id, campo, vigente_desde desc, id desc);

create trigger rechazar_borrado before delete on correcciones_de_pasos_a_nivel
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on correcciones_de_pasos_a_nivel
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on correcciones_de_pasos_a_nivel
  for each row execute function red_ferroviaria.proteger_historia('pisar');

-- ADR 0011: la aplicación lee y agrega; nunca borra ni cambia.
select plataforma.otorgar_a_app('correcciones_de_pasos_a_nivel', array['select', 'insert']);
