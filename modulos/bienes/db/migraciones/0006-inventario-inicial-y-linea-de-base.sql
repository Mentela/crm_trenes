-- Inventario inicial firmado en el Acta de TdP (REQ-BIE-006; contrato 5.4.2 y 1.1.1.158) y línea de base de los dos
-- primeros años (REQ-BIE-007; contrato 9.6.7, técnico 26.2.6, anexo IV 5; circular 5, consultas 121 a 125).
--
-- El estado de cada bien vive en el inventario vivo: una columna más de cada versión del maestro, así el estado a una
-- fecha es el de la versión que regía y cambiarlo es una versión nueva (REQ-BIE-001). El inventario inicial congela,
-- por empresa y línea, cada bien transferido con su versión, su estado, su relevamiento, sus observaciones («en
-- discrepancia») y sus ocupaciones, con la huella SHA-256 de ese contenido y las constancias de firma de las tres
-- partes. No cambia ni se borra: los cambios posteriores son versiones nuevas del inventario vivo.
--
-- Un reclamo de la AC sobre un bien se compara contra esa línea de base. Multiempresa (contrato 7.2.10.2): lleva
-- `empresa_id`, `linea` y `ramal` (los de su bien al cargarlo o editarlo) con índice; la empresa no cambia nunca.

-- Interpretación (validar con el asesor): la escala de REQ-BIE-022, de mejor a peor. Nulo: sin estado cargado.
alter table versiones_bien
  add column estado text check (estado in ('bueno', 'regular', 'malo', 'fuera_de_servicio'));

create table inventarios_iniciales (
  id text primary key check (id ~ '^bii_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  -- Es de la línea entera (sin ramal), como el informe conjunto del que sale.
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  informe_conjunto_id text not null references informes_conjuntos (id),
  fecha_del_acta date not null,
  referencia_del_acta text not null check (btrim(referencia_del_acta) <> '' and length(referencia_del_acta) <= 300),
  -- Lo que se congeló y firmó, y la huella SHA-256 de su JSON canónico (`dominio/lineaDeBase.ts`).
  contenido jsonb not null check (jsonb_typeof(contenido) = 'object'),
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  -- Contrato 5.4.2: una constancia por parte (concesionario, Concedente y BCyL), cada una con la huella que firmó.
  firmas jsonb not null check (jsonb_typeof(firmas) = 'array' and jsonb_array_length(firmas) = 3),
  bienes integer not null check (bienes > 0),
  en_discrepancia integer not null check (en_discrepancia >= 0 and en_discrepancia <= bienes),
  congelado_por text not null,
  congelado_en timestamptz not null,
  -- El Acta de TdP es una por línea: el inventario inicial no se vuelve a congelar.
  constraint un_inventario_inicial_por_linea unique (empresa_id, linea),
  constraint un_inventario_por_informe unique (informe_conjunto_id)
);

create index inventarios_iniciales_por_linea on inventarios_iniciales (empresa_id, linea);

create table reclamos_de_la_ac (
  id text primary key check (id ~ '^rac_[0-9a-f-]{36}$'),
  bien_id text not null,
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  fecha date not null,
  referencia text not null check (btrim(referencia) <> '' and length(referencia) <= 300),
  descripcion text not null check (btrim(descripcion) <> '' and length(descripcion) <= 4000),
  -- El estado en que la AC constató el bien (opcional): entra en la comparación con el inicial (contrato 9.6.7).
  estado_constatado text check (estado_constatado in ('bueno', 'regular', 'malo', 'fuera_de_servicio')),
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null,
  actualizado_por text not null,
  actualizado_en timestamptz not null,
  -- El bien es de la misma empresa que el reclamo.
  foreign key (bien_id, empresa_id) references bienes (id, empresa_id)
);

create index reclamos_de_la_ac_por_alcance on reclamos_de_la_ac (empresa_id, linea, ramal);
create index reclamos_de_la_ac_por_bien on reclamos_de_la_ac (bien_id);

create trigger rechazar_borrado before delete on inventarios_iniciales
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on inventarios_iniciales
  for each statement execute function bienes.rechazar_borrado();
create trigger constancia_inmutable before update on inventarios_iniciales
  for each row execute function bienes.constancia_inmutable();

create trigger rechazar_borrado before delete on reclamos_de_la_ac
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on reclamos_de_la_ac
  for each statement execute function bienes.rechazar_borrado();
create trigger empresa_inmutable before update on reclamos_de_la_ac
  for each row execute function bienes.empresa_inmutable();

-- La aplicación (crm_app, ADR 0011): el inventario inicial solo se lee y se agrega; el reclamo también se edita.
select plataforma.otorgar_a_app('inventarios_iniciales', array['select', 'insert']);
select plataforma.otorgar_a_app('reclamos_de_la_ac', array['select', 'insert', 'update']);
