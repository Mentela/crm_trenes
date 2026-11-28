-- Pedidos de informe al personal y descargos, órdenes sobre el paso a nivel y cierre del cruce irregular (T1-25;
-- REQ-SUC-007 y REQ-SUC-032).
--
-- Pedido de informe y descargo (SO-PE-001 V.1.11 y V.3.4 a V.3.7; formularios /06 y /07): cada pedido notificado a un
-- agente abre su reloj de 48 h (`relojes_del_suceso`, clave `pedido_de_informe:<id>`) y lo cumple la recepción del
-- descargo firmado. Lo que se registra se parte en dos:
--
-- - `pedidos_de_informe` y `descargos_de_pedido`: solo ids y horas (notificación, firma y recepción). Es lo que leen
--   las rutas, el reloj y los conteos.
-- - `pedidos_de_informe_reservados` y `descargos_reservados`: el agente, lo que se le pregunta, lo que responde y la
--   huella SHA-256 de cada uno (Ley 25.326). Marcadas `reservado`: ninguna ruta las lee y T1-56 las deja fuera de las
--   exportaciones. Su lectura auditada es T1-87.
--
-- Órdenes sobre el paso a nivel (SO-PE-001 V.3.3.2 a V.3.3.4): un accidente en un paso a nivel o un cruce irregular
-- emite la orden de relevamiento (Infraestructura) y, si es un cruce irregular, la de cierre (Vía y Obras); una sola
-- vez por suceso y orden. El cierre del cruce irregular se registra una vez, con la constancia de escribano cargada en
-- el expediente.
--
-- Todo es inalterable (`rechazar_cambio`, 0003), no se borra (`rechazar_borrado`, 0001) y lleva su conservación.

create table pedidos_de_informe (
  id text primary key check (id ~ '^pin_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  -- Notificación del pedido al agente: desde ahí corren las 48 h.
  notificado_en timestamptz not null,
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  constraint pedido_del_suceso unique (id, suceso_id)
);

create index pedidos_de_informe_por_suceso on pedidos_de_informe (suceso_id);

create table pedidos_de_informe_reservados (
  pedido_id text primary key,
  suceso_id text not null references sucesos (id),
  -- El agente al que se le pide el informe: nombre o legajo, al menos uno.
  agente_nombre text check (length(agente_nombre) <= 200),
  agente_legajo text check (length(agente_legajo) <= 40),
  -- Lo que se le pregunta (formulario /06).
  contenido jsonb not null default '{}' check (jsonb_typeof(contenido) = 'object'),
  -- SHA-256 del agente y el contenido: la constancia de lo notificado.
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  conservar_hasta date not null,
  constraint pedido_reservado_del_pedido foreign key (pedido_id, suceso_id)
    references pedidos_de_informe (id, suceso_id),
  constraint identifica_al_agente check (coalesce(btrim(agente_nombre), btrim(agente_legajo), '') <> '')
);

comment on table pedidos_de_informe_reservados is
  'reservado: agente y contenido del pedido de informe (SO-PE-001/06; Ley 25.326). Ninguna ruta lo lee; solo una consulta auditada (T1-87).';

create table descargos_de_pedido (
  id text primary key check (id ~ '^des_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  -- Un descargo por pedido: cumple su reloj.
  pedido_id text not null unique,
  -- Firma del agente y recepción del descargo firmado (formulario /07).
  firmado_en timestamptz not null,
  recibido_en timestamptz not null,
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  constraint descargo_del_pedido foreign key (pedido_id, suceso_id) references pedidos_de_informe (id, suceso_id),
  constraint descargo_del_suceso unique (id, suceso_id),
  constraint firmado_antes_de_recibirlo check (firmado_en <= recibido_en)
);

create index descargos_de_pedido_por_suceso on descargos_de_pedido (suceso_id);

create table descargos_reservados (
  descargo_id text primary key,
  suceso_id text not null references sucesos (id),
  -- Lo que responde el agente (formulario /07).
  contenido jsonb not null default '{}' check (jsonb_typeof(contenido) = 'object'),
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  conservar_hasta date not null,
  constraint descargo_reservado_del_descargo foreign key (descargo_id, suceso_id)
    references descargos_de_pedido (id, suceso_id)
);

comment on table descargos_reservados is
  'reservado: contenido del descargo del agente (SO-PE-001/07; Ley 25.326). Ninguna ruta lo lee; solo una consulta auditada (T1-87).';

-- SO-PE-001 V.3.3.2 a V.3.3.4: la orden que abre mantenimiento después de un accidente en el paso.
create table ordenes_de_paso_del_suceso (
  id text primary key check (id ~ '^ord_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  orden text not null check (orden in ('relevamiento', 'cierre')),
  emitida_en timestamptz not null default now(),
  conservar_hasta date not null,
  registrado_por text not null,
  constraint orden_unica_por_suceso unique (suceso_id, orden)
);

-- SO-PE-001 V.3.3.4: Vía y Obras cierra el cruce irregular con constancia de escribano.
create table cierres_de_cruce_del_suceso (
  id text primary key check (id ~ '^cie_[0-9a-f-]{36}$'),
  suceso_id text not null unique references sucesos (id),
  -- El cruce en red ferroviaria, si estaba relevado.
  cruce_id text check (cruce_id is null or (btrim(cruce_id) <> '' and length(cruce_id) <= 100)),
  cerrado_en timestamptz not null,
  -- La constancia de escribano del expediente.
  documento_id text not null,
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  constraint constancia_del_suceso foreign key (documento_id, suceso_id)
    references documentos_del_suceso (id, suceso_id)
);

do $$
declare
  tabla text;
begin
  foreach tabla in array array['pedidos_de_informe', 'pedidos_de_informe_reservados', 'descargos_de_pedido',
      'descargos_reservados', 'ordenes_de_paso_del_suceso', 'cierres_de_cruce_del_suceso'] loop
    execute format('create trigger rechazar_borrado before delete on sucesos.%I
      for each row execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger rechazar_truncate before truncate on sucesos.%I
      for each statement execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger conservacion_no_se_acorta before update of conservar_hasta on sucesos.%I
      for each row execute function sucesos.conservacion_no_se_acorta()', tabla);
    execute format('create trigger rechazar_cambio before update on sucesos.%I
      for each row execute function sucesos.rechazar_cambio()', tabla);
    perform plataforma.otorgar_a_app(format('sucesos.%I', tabla)::regclass, array['select', 'insert', 'update']);
  end loop;
end;
$$;
