-- Informes emitidos (REQ-PLA-009; contrato 24 y anexo IV: informes a la CNRT reproducibles ante un sumario).
-- Cada fila guarda con qué plantilla y versión, con qué datos (JSON canónico) y a qué fecha de corte se generó el
-- PDF, y dónde quedó en el almacén de archivos con su huella. Con eso, regenerarlo tiene que dar la misma huella.

create table emitidos (
  id text primary key,
  empresa text not null,
  linea text,
  plantilla text not null check (plantilla ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  version_plantilla integer not null check (version_plantilla > 0),
  corte timestamptz not null,
  -- Texto y no jsonb: jsonb reordena claves y normaliza números, y el informe se regenera desde estos bytes exactos.
  datos text not null,
  huella_datos text not null check (huella_datos ~ '^[0-9a-f]{64}$'),
  archivo_clave text not null unique,
  archivo_version text not null,
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  tamano integer not null check (tamano > 0),
  emitido_en timestamptz not null,
  -- Emitir dos veces lo mismo devuelve el informe ya emitido.
  unique (empresa, plantilla, version_plantilla, corte, huella_datos)
);

create index emitidos_por_corte on emitidos (empresa, plantilla, corte desc);

-- Un informe emitido es un documento presentado: no se modifica ni se borra (arquitectura, «Inalterabilidad»).
create function rechazar_cambio_de_emitido() returns trigger
language plpgsql as $$
begin
  raise exception 'informes.emitidos es inalterable: % rechazado', tg_op using errcode = 'restrict_violation';
end;
$$;

create trigger emitidos_inalterables
  before update or delete on emitidos
  for each row execute function rechazar_cambio_de_emitido();

create trigger emitidos_sin_truncate
  before truncate on emitidos
  for each statement execute function rechazar_cambio_de_emitido();
