-- Cierre del informe conjunto de existencia y estado de los bienes transferidos (REQ-BIE-003; contrato 5.2.1 inc. 1,
-- 6.1.1, 6.1.4 a 6.1.6; PBCG 3.2.2.2) y observaciones y discrepancias del concesionario sobre su estado (REQ-BIE-005;
-- contrato 6.1.3, 6.1.5 y 6.3.5; circular 5, consulta 63; PBCG 4.2.1.8 y 4.2.1.9; contrato 5.2.7).
--
-- Multiempresa (contrato 7.2.10.2): toda tabla lleva `empresa_id`. El informe es de una empresa y una línea (no tiene
-- ramal: se cierra entero, con todos los bienes transferidos de la línea), con índice por las dos. Una observación
-- cuelga de su bien (clave foránea compuesta con la empresa) y se autoriza por la línea y el ramal actuales del bien,
-- como el relevamiento; sus fotos cuelgan de la observación. Ningún registro se borra ni cambia: el informe cerrado es
-- el que se presentó, y una observación es la constancia de lo que el concesionario observó en su única oportunidad.

create table informes_conjuntos (
  id text primary key check (id ~ '^inc_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  -- El informe tal como se cerró: cada bien transferido con su relevamiento, sus observaciones y sus ocupaciones (sin
  -- la identidad de los ocupantes, que no sale de `bienes.ocupantes`: Ley 25.326).
  contenido jsonb not null check (jsonb_typeof(contenido) = 'object'),
  bienes integer not null check (bienes > 0),
  en_discrepancia integer not null check (en_discrepancia >= 0 and en_discrepancia <= bienes),
  cerrado_por text not null,
  cerrado_en timestamptz not null,
  -- Contrato 6.1.1 y 6.3.5: un solo informe inicial por empresa y línea; cerrado, se acaba la oportunidad de observar.
  constraint un_informe_por_linea unique (empresa_id, linea)
);

create index informes_conjuntos_por_linea on informes_conjuntos (empresa_id, linea);

create table observaciones (
  id text primary key check (id ~ '^obs_[0-9a-f-]{36}$'),
  bien_id text not null,
  empresa_id text not null check (empresa_id <> ''),
  -- Contrato 6.1.3 y 6.1.5: qué observa el concesionario sobre el estado del bien y qué dato del anexo del PBCP
  -- contradice (el campo, por ejemplo «estado», y lo que dice el anexo).
  texto text not null check (btrim(texto) <> '' and length(texto) <= 4000),
  anexo_campo text not null check (btrim(anexo_campo) <> '' and length(anexo_campo) <= 200),
  anexo_valor text not null check (btrim(anexo_valor) <> '' and length(anexo_valor) <= 2000),
  -- Contrato 6.1.3: si además pide la desafectación del bien por no servir.
  pide_desafectacion boolean not null default false,
  registrada_por text not null,
  registrada_en timestamptz not null,
  unique (id, empresa_id),
  foreign key (bien_id, empresa_id) references bienes (id, empresa_id)
);

create index observaciones_por_empresa on observaciones (empresa_id, bien_id);

-- Las fotos de una observación: la huella SHA-256 del archivo, quién la tomó y cuándo (la hora de captura, no la de
-- carga), como constancia (REQ-BIE-005).
create table fotos_de_observacion (
  id text primary key check (id ~ '^fob_[0-9a-f-]{36}$'),
  observacion_id text not null,
  empresa_id text not null check (empresa_id <> ''),
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  nombre text not null check (btrim(nombre) <> '' and length(nombre) <= 300),
  autor text not null check (btrim(autor) <> '' and length(autor) <= 300),
  capturada_en timestamptz not null,
  registrada_por text not null,
  registrada_en timestamptz not null,
  -- El orden en que se cargaron (varias pueden llegar en el mismo instante).
  secuencia bigint generated always as identity,
  constraint una_foto_por_huella unique (observacion_id, huella),
  foreign key (observacion_id, empresa_id) references observaciones (id, empresa_id)
);

create index fotos_de_observacion_por_empresa on fotos_de_observacion (empresa_id, observacion_id);

create function bienes.constancia_inmutable() returns trigger
language plpgsql as $$
begin
  raise exception 'bienes.%: el registro no cambia', tg_table_name
    using errcode = 'insufficient_privilege';
end;
$$;

create trigger rechazar_borrado before delete on informes_conjuntos
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on informes_conjuntos
  for each statement execute function bienes.rechazar_borrado();
create trigger constancia_inmutable before update on informes_conjuntos
  for each row execute function bienes.constancia_inmutable();

create trigger rechazar_borrado before delete on observaciones
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on observaciones
  for each statement execute function bienes.rechazar_borrado();
create trigger constancia_inmutable before update on observaciones
  for each row execute function bienes.constancia_inmutable();

create trigger rechazar_borrado before delete on fotos_de_observacion
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on fotos_de_observacion
  for each statement execute function bienes.rechazar_borrado();
create trigger constancia_inmutable before update on fotos_de_observacion
  for each row execute function bienes.constancia_inmutable();

-- La aplicación (crm_app, ADR 0011) lee y agrega: nada de esto se edita ni se borra.
select plataforma.otorgar_a_app('informes_conjuntos', array['select', 'insert']);
select plataforma.otorgar_a_app('observaciones', array['select', 'insert']);
select plataforma.otorgar_a_app('fotos_de_observacion', array['select', 'insert']);
