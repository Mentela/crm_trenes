-- Correcciones del km y de los datos del anexo de una obra de arte (T1-482; REQ-RED-017 y REQ-RED-033).
--
-- La fila de `obras_de_arte` guarda lo que se cargó y no se pisa (0012; contrato 24.3.3). Cada corrección se agrega acá,
-- por campo, igual que las de un paso a nivel (0021-correcciones-de-pasos-a-nivel.sql): el valor de un campo a una fecha
-- es el de la corrección con el inicio más cercano a esa fecha sin pasarla; con el mismo inicio, la última registrada;
-- sin ninguna, el de `obras_de_arte`. Se lee con `obrasConSusDatos` (`aplicacion/obrasDeArte.ts`).
--
-- A diferencia de un paso a nivel, `null` es «sin dato» (en `observaciones`, que no hay): los anexos dejan muchos campos
-- vacíos y no hay otra ruta para completarlos.
-- Sin claves foráneas, como el resto del esquema: así su TRUNCATE sigue llegando a `rechazar_borrado()`.

create table correcciones_de_obras_de_arte (
  id bigint generated always as identity primary key,
  obra_de_arte_id bigint not null,
  -- Los nombres de `obras_de_arte.sin_dato`: cada componente del estado va como `estado.<componente>`.
  campo text not null check (campo in ('km', 'tipo', 'tablero', 'longitud', 'luz', 'material', 'provincia',
                                       'estado.tramo', 'estado.pilares', 'estado.alasYEstribos', 'estado.general',
                                       'observaciones')),
  caso text not null check (caso in ('mal-cargado', 'cambio')),
  anterior text,
  valor text,
  vigente_desde date not null,
  cambio_id bigint not null,
  registrado_en timestamptz not null default now(),
  constraint correcciones_de_obras_de_arte_cambia check (anterior is distinct from valor),
  -- Volver a «sin dato» es decir que nunca se supo: no es algo que cambie un día. El km siempre está.
  constraint correcciones_de_obras_de_arte_sin_dato
    check (valor is not null or (caso = 'mal-cargado' and campo <> 'km')),
  -- Los mismos valores que admite `obras_de_arte`; el km y los metros, siempre a la milésima.
  constraint correcciones_de_obras_de_arte_valor check (
    valor is null or case
      when campo = 'km' then valor ~ '^-?\d{1,6}\.\d{3}$'
      when campo in ('longitud', 'luz') then valor ~ '^\d{1,6}\.\d{3}$' and valor !~ '^0+\.0+$'
      when campo = 'tipo' then valor in ('puente-metalico', 'puente-de-hormigon', 'alcantarilla', 'viaducto', 'tunel',
                                         'puente-a-desnivel')
      when campo = 'tablero' then valor in ('abierto', 'cerrado')
      when campo = 'provincia' then valor ~ '^AR-[A-Z]$'
      when campo like 'estado.%' then valor ~ '^(B|R|M|MB|EA|CB|FB|CR|ES)( (B|R|M|MB|EA|CB|FB|CR|ES))*$'
      else btrim(valor) <> ''
    end
  )
);

comment on table correcciones_de_obras_de_arte is
  'Correcciones del km y de los datos del anexo de cada obra de arte, con lo que decía antes (REQ-RED-017; REQ-RED-033)';
comment on column correcciones_de_obras_de_arte.anterior is
  'Lo que regía ese día antes de la corrección; null es «sin dato»';
comment on column correcciones_de_obras_de_arte.valor is
  'Lo que vale desde vigente_desde; null es «sin dato»';
comment on column correcciones_de_obras_de_arte.cambio_id is
  'El cambio que la respalda (tabla cambios): motivo, autor y si es retroactiva';

create index correcciones_de_obras_de_arte_por_obra
  on correcciones_de_obras_de_arte (obra_de_arte_id, campo, vigente_desde desc, id desc);

create trigger rechazar_borrado before delete on correcciones_de_obras_de_arte
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on correcciones_de_obras_de_arte
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on correcciones_de_obras_de_arte
  for each row execute function red_ferroviaria.proteger_historia('pisar');

-- ADR 0011: la aplicación lee y agrega; nunca borra ni cambia.
select plataforma.otorgar_a_app('correcciones_de_obras_de_arte', array['select', 'insert']);
