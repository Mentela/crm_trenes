-- Envíos a la AC con hora y constancia (T1-79): la comunicación del pasivo preexistente no conocido (REQ-AMB-007;
-- contrato 19.5.1: dentro de los 20 días hábiles de detectado, para eximirse de responsabilidad) y la respuesta a un
-- pedido de información (REQ-AMB-017; contrato 19.6.8 y 24.1.5; anexo IV 5.5: 1.000 UP por día sin presentar).
--
-- Cada envío guarda cuándo salió, por qué medio, la constancia de la entrega (número de nota o expediente), el texto
-- con su huella, la huella de cada foto o documento enviado y la del conjunto, el vencimiento del reloj a la hora del
-- envío y si salió a tiempo. Uno por pasivo y uno por pedido. Después del envío no cambia nada de lo enviado: la base
-- rechaza el UPDATE del envío, vincular otro documento a un pedido respondido y cambiar la clasificación, la detección
-- o el vencimiento de un pasivo comunicado, o la recepción, el plazo o el vencimiento de un pedido respondido.
--
-- Multiempresa (contrato 7.2.10.2): cada fila lleva `empresa_id`, `linea` y `ramal` (los del pasivo o el pedido), con
-- índice. Conservación (REQ-AMB-021, contrato 24.3.3): ni DELETE, ni TRUNCATE, ni UPDATE, y `conservar_hasta`.

create table comunicaciones_pasivo (
  id text primary key check (id ~ '^cpa_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  -- Una comunicación por pasivo. Sin clave foránea, como la remediación: con ella, el TRUNCATE de los pasivos
  -- fallaría por la referencia antes de llegar al trigger que lo rechaza (y lo audita como 42501).
  pasivo_detectado_id text not null unique check (pasivo_detectado_id ~ '^pdt_[0-9a-f-]{36}$'),
  texto text not null check (btrim(texto) <> '' and length(texto) <= 8000),
  texto_huella text not null check (texto_huella ~ '^[0-9a-f]{64}$'),
  -- Las fotos enviadas, en orden: [{ clave, version, huella, tipo, tamano }], cada una en el almacén con bloqueo.
  fotos jsonb not null check (jsonb_typeof(fotos) = 'array' and jsonb_array_length(fotos) <= 20),
  -- La constancia del conjunto: SHA-256 del pasivo, la huella del texto y la de cada foto.
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  enviada_en timestamptz not null,
  medio text not null check (medio in ('mesa_de_entradas', 'expediente_electronico', 'correo_electronico')),
  referencia text not null check (btrim(referencia) <> '' and length(referencia) <= 200),
  -- El vencimiento del aviso a la hora del envío y si salió dentro del plazo.
  aviso_vence_en timestamptz not null,
  a_tiempo boolean not null,
  registrada_por text not null,
  registrada_en timestamptz not null default now(),
  conservar_hasta date not null,
  constraint a_tiempo_coherente check (a_tiempo = (enviada_en <= aviso_vence_en))
);

create index comunicaciones_pasivo_por_alcance on comunicaciones_pasivo (empresa_id, linea, ramal);

create table respuestas_pedido_informacion (
  id text primary key check (id ~ '^rpi_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  -- Una respuesta por pedido.
  pedido_id text not null unique references pedidos_informacion (id),
  texto text not null check (btrim(texto) <> '' and length(texto) <= 8000),
  texto_huella text not null check (texto_huella ~ '^[0-9a-f]{64}$'),
  -- Los documentos vinculados al pedido que salieron con la respuesta: [{ documentoId, clase, huella }].
  documentos jsonb not null check (jsonb_typeof(documentos) = 'array' and jsonb_array_length(documentos) >= 1),
  -- La constancia del conjunto: SHA-256 del pedido, la huella del texto y la de cada documento.
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  enviada_en timestamptz not null,
  medio text not null check (medio in ('mesa_de_entradas', 'expediente_electronico', 'correo_electronico')),
  referencia text not null check (btrim(referencia) <> '' and length(referencia) <= 200),
  vence_en timestamptz not null,
  a_tiempo boolean not null,
  registrada_por text not null,
  registrada_en timestamptz not null default now(),
  conservar_hasta date not null,
  constraint ramal_con_linea check (ramal is null or linea is not null),
  constraint a_tiempo_coherente check (a_tiempo = (enviada_en <= vence_en))
);

create index respuestas_pedido_informacion_por_alcance on respuestas_pedido_informacion (empresa_id, linea, ramal);

create trigger rechazar_borrado before delete on comunicaciones_pasivo
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on comunicaciones_pasivo
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on comunicaciones_pasivo
  for each row execute function ambiente.rechazar_modificacion();

create trigger rechazar_borrado before delete on respuestas_pedido_informacion
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on respuestas_pedido_informacion
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on respuestas_pedido_informacion
  for each row execute function ambiente.rechazar_modificacion();

-- Contrato 19.5.1: lo comunicado se juzgó contra la detección y el vencimiento de ese momento; no cambian después.
create function ambiente.pasivo_comunicado_inmutable() returns trigger
language plpgsql as $$
begin
  if (new.clasificacion, new.detectado_en, new.aviso_vence_en)
       is distinct from (old.clasificacion, old.detectado_en, old.aviso_vence_en)
     and exists (select 1 from ambiente.comunicaciones_pasivo where pasivo_detectado_id = old.id) then
    raise exception 'ambiente.%: el pasivo ya se comunicó a la AC', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger pasivo_comunicado_inmutable before update on pasivos_detectados
  for each row execute function ambiente.pasivo_comunicado_inmutable();

-- Contrato 19.6.8: lo respondido se juzgó contra la recepción y el plazo de ese momento; no cambian después.
create function ambiente.pedido_respondido_inmutable() returns trigger
language plpgsql as $$
begin
  if (new.recibido_en, new.plazo_cantidad, new.plazo_unidad, new.vence_en)
       is distinct from (old.recibido_en, old.plazo_cantidad, old.plazo_unidad, old.vence_en)
     and exists (select 1 from ambiente.respuestas_pedido_informacion where pedido_id = old.id) then
    raise exception 'ambiente.%: el pedido ya se respondió', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger pedido_respondido_inmutable before update on pedidos_informacion
  for each row execute function ambiente.pedido_respondido_inmutable();

-- Contrato 19.6.8 (REQ-AMB-017): después del envío, la respuesta no suma ni reemplaza documentos.
create function ambiente.respuesta_enviada_cerrada() returns trigger
language plpgsql as $$
begin
  if exists (select 1 from ambiente.respuestas_pedido_informacion where pedido_id = new.pedido_id) then
    raise exception 'ambiente.%: la respuesta del pedido ya se envió', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger respuesta_enviada_cerrada before insert on documentos_pedido_informacion
  for each row execute function ambiente.respuesta_enviada_cerrada();

-- La aplicación (crm_app, ADR 0011) solo agrega envíos.
select plataforma.otorgar_a_app('comunicaciones_pasivo', array['select', 'insert']);
select plataforma.otorgar_a_app('respuestas_pedido_informacion', array['select', 'insert']);
