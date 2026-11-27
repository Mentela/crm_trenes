-- Peaje máximo de cada línea con su historial y su causa (REQ-PEA-001; PBCG 2.1.1.108 a 2.1.1.110 y 3.2.6; contrato
-- 13.1.2, 13.2.8, 13.2.9 y 13.3). Cada valor es un registro nuevo: el inicial, con el acto de adjudicación; los
-- siguientes, con su causa, el acto que los aprueba y la fecha desde la que rigen. Un valor de toda la línea rige hasta
-- que empieza el siguiente; un incremento de un tramo (temporal o del ramal C-14) rige en su tramo y entre sus fechas.
--
-- Montos en US$ por TKM con 5 decimales (PBCG 10.4.1 inc. 1, circular 3, consulta 51): `numeric(12, 5)`, nunca float.
-- Multiempresa (contrato 7.2.10.2): cada fila lleva `empresa_id`, `linea` y, la de un tramo, `ramal`, con índice.
-- Inalterabilidad (REQ-PEA-001: no se borra ni se edita un valor ya registrado): ni UPDATE, ni DELETE, ni TRUNCATE.

create table valores_peaje_maximo (
  id text primary key check (id ~ '^pmx_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  causa text not null check (
    causa in ('adjudicacion', 'actualizacion_anual', 'suba_oo', 'recomposicion', 'incremento_temporal_tramo',
              'ramal_c14')
  ),
  valor numeric(12, 5) not null check (valor > 0),
  -- Contrato 13.2.9: la recomposición discrimina su componente; ninguna otra causa lo lleva.
  componente_recomposicion numeric(12, 5) check (componente_recomposicion <> 0),
  acto text not null check (btrim(acto) <> '' and length(acto) <= 500),
  acto_fecha date not null,
  -- Tramo de un ramal, del km de inicio inclusive al de fin exclusive. Solo en los incrementos de tramo.
  ramal text check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km_desde numeric(9, 3) check (km_desde >= 0),
  km_hasta numeric(9, 3),
  vigente_desde date not null,
  -- Exclusive. Solo en los incrementos de tramo, que son temporales; un valor de la línea rige hasta el siguiente.
  vigente_hasta date,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  constraint componente_solo_en_recomposicion check ((causa = 'recomposicion') = (componente_recomposicion is not null)),
  constraint tramo_completo check (
    (ramal is null and km_desde is null and km_hasta is null)
    or (ramal is not null and km_desde is not null and km_hasta > km_desde)
  ),
  constraint tramo_solo_en_incrementos check (
    case when causa in ('incremento_temporal_tramo', 'ramal_c14')
      then ramal is not null and vigente_hasta is not null
      else ramal is null and vigente_hasta is null
    end
  ),
  -- Contrato 13.3.1: el aumento del ramal C-14 es solo de la línea Belgrano.
  constraint c14_de_belgrano check (causa <> 'ramal_c14' or linea = 'belgrano'),
  constraint vigencia_ordenada check (vigente_hasta is null or vigente_hasta > vigente_desde),
  -- Un único peaje máximo vigente por línea, tramo y fecha: dos incrementos del mismo tramo no se superponen.
  constraint un_incremento_por_tramo_y_fecha exclude using gist (
    linea with =,
    ramal with =,
    numrange(km_desde, km_hasta, '[)') with &&,
    daterange(vigente_desde, vigente_hasta, '[)') with &&
  ) where (ramal is not null)
);

-- La adjudicación fija el peaje máximo inicial una sola vez por línea, y dos valores de la línea no empiezan el mismo
-- día: para cada fecha hay uno solo.
create unique index valores_peaje_maximo_una_adjudicacion on valores_peaje_maximo (linea)
  where causa = 'adjudicacion';
create unique index valores_peaje_maximo_uno_por_dia on valores_peaje_maximo (linea, vigente_desde)
  where ramal is null;

create index valores_peaje_maximo_por_alcance on valores_peaje_maximo (empresa_id, linea, ramal);
create index valores_peaje_maximo_por_vigencia on valores_peaje_maximo (linea, vigente_desde, id);

create trigger rechazar_cambio before update or delete on valores_peaje_maximo
  for each row execute function peaje.rechazar_cambio();
create trigger rechazar_truncate before truncate on valores_peaje_maximo
  for each statement execute function peaje.rechazar_cambio();

-- La aplicación (crm_app, ADR 0011) solo lee y agrega valores.
select plataforma.otorgar_a_app('valores_peaje_maximo', array['select', 'insert']);
