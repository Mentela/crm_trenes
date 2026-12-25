-- Correcciones de la condición legal de un paso a nivel (T1-446; REQ-RED-014 y REQ-RED-033; anexo IV 5.3.3).
--
-- Un cambio posterior a todo lo registrado sigue entrando como versión en `condiciones_legales_de_pasos` (0011). Lo que
-- estaba mal cargado, o cambió antes de una versión que ya está, se agrega acá, igual que los datos del anexo
-- (0021-correcciones-de-pasos-a-nivel.sql): con lo que decía antes, desde cuándo vale y el cambio que lo respalda
-- (motivo, autor y si es retroactivo). Nada se pisa ni se borra (contrato 24.3.3).
--
-- La condición a una fecha sale de las dos tablas juntas: la del inicio más cercano a la fecha sin pasarla y, con el
-- mismo inicio, la última registrada, que es la del `cambio_id` más alto. Por eso `vigente_hasta` de una versión ya no
-- alcanza para saber qué rige: se lee con `condicionesALaFecha` (`aplicacion/condicionLegal.ts`).
-- Sin claves foráneas, como el resto del esquema: así su TRUNCATE sigue llegando a `rechazar_borrado()`.

create table correcciones_de_condiciones_legales (
  id bigint generated always as identity primary key,
  paso_a_nivel_id bigint not null,
  caso text not null check (caso in ('mal-cargado', 'cambio')),
  -- `null` es «sin dato»: lo que decía antes y lo que dice.
  condicion_anterior text check (condicion_anterior in ('autorizado', 'no-autorizado')),
  antecedente_anterior text,
  condicion text check (condicion in ('autorizado', 'no-autorizado')),
  antecedente text check (btrim(antecedente) <> ''),
  vigente_desde date not null,
  cambio_id bigint not null,
  registrado_en timestamptz not null default now(),
  -- Técnico 25.3.10.4: un cruce autorizado lleva el antecedente de su habilitación.
  constraint correcciones_de_condiciones_legales_autorizado_con_antecedente
    check (condicion is distinct from 'autorizado' or antecedente is not null),
  -- Volver a «sin dato» es decir que nunca se supo: no es algo que cambie un día.
  constraint correcciones_de_condiciones_legales_sin_dato
    check (condicion is not null or (caso = 'mal-cargado' and antecedente is null)),
  constraint correcciones_de_condiciones_legales_cambia
    check ((condicion, antecedente) is distinct from (condicion_anterior, antecedente_anterior))
);

comment on table correcciones_de_condiciones_legales is
  'Correcciones de la condición legal de cada cruce, con lo que decía antes; condición null es «sin dato» (REQ-RED-014)';

create index correcciones_de_condiciones_legales_por_paso
  on correcciones_de_condiciones_legales (paso_a_nivel_id, vigente_desde desc, cambio_id desc);

create trigger rechazar_borrado before delete on correcciones_de_condiciones_legales
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on correcciones_de_condiciones_legales
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on correcciones_de_condiciones_legales
  for each row execute function red_ferroviaria.proteger_historia('pisar');

-- ADR 0011: la aplicación lee y agrega; nunca borra ni cambia.
select plataforma.otorgar_a_app('correcciones_de_condiciones_legales', array['select', 'insert']);
