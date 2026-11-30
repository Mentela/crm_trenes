-- Presentación a la AC de la línea de base y del SGAS con fecha y constancia (REQ-AMB-003 y REQ-AMB-004; contrato
-- 19.1.1, 19.1.2, 19.4.1 a 19.4.3 y 19.6.1; anexo IV 5.5: 5.000 UP por infracción y 1.000 UP por día sin subsanar).
--
-- Cada presentación es de una versión (de la línea de base o del SGAS), una sola vez, y guarda cuándo se entregó, por
-- qué medio, la constancia de la entrega (número de nota o expediente), la huella de lo presentado (la del paquete
-- congelado de la línea de base, o la del documento del SGAS) y, si se adjuntó, el acuse de recibo en el almacén con
-- su huella. La versión registra su `presentada_en` en la misma transacción: con eso se cumple el reloj de la TdP.
--
-- Multiempresa (contrato 7.2.10.2): cada fila lleva `empresa_id` y, la de la línea de base, `linea`, con índice. El
-- SGAS es de toda la empresa (sin línea).
--
-- Conservación (REQ-AMB-021, contrato 24.3.3): no admite DELETE, TRUNCATE ni UPDATE, y lleva `conservar_hasta`.

create table presentaciones_ac (
  id text primary key check (id ~ '^pre_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  objeto text not null check (objeto in ('linea_de_base', 'sgas')),
  linea text check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  -- Una presentación por versión.
  version_linea_base_id text unique references versiones_linea_base (id),
  version_sgas_id text unique references versiones_sgas (id),
  numero integer not null check (numero >= 1),
  -- Lo que se presentó: la huella del contenido congelado o del documento del SGAS.
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  presentada_en timestamptz not null,
  medio text not null check (medio in ('mesa_de_entradas', 'expediente_electronico', 'correo_electronico')),
  referencia text not null check (btrim(referencia) <> '' and length(referencia) <= 200),
  -- El acuse de recibo, si se adjuntó.
  documento_clave text,
  documento_version text,
  documento_huella text check (documento_huella ~ '^[0-9a-f]{64}$'),
  documento_tipo text,
  documento_tamano bigint check (documento_tamano > 0),
  registrada_por text not null,
  registrada_en timestamptz not null default now(),
  conservar_hasta date not null,
  constraint objeto_coherente check (
    (objeto = 'linea_de_base' and version_linea_base_id is not null and version_sgas_id is null and linea is not null)
    or (objeto = 'sgas' and version_sgas_id is not null and version_linea_base_id is null and linea is null)
  ),
  constraint documento_completo check (
    (documento_clave is null) = (documento_version is null)
    and (documento_clave is null) = (documento_huella is null)
    and (documento_clave is null) = (documento_tipo is null)
    and (documento_clave is null) = (documento_tamano is null)
  )
);

create index presentaciones_ac_por_alcance on presentaciones_ac (empresa_id, linea);

create trigger rechazar_borrado before delete on presentaciones_ac
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on presentaciones_ac
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on presentaciones_ac
  for each row execute function ambiente.rechazar_modificacion();

-- Una versión «presentada» tiene su fecha de presentación, y esa fecha se fija una sola vez (contrato 19.4.1).
alter table versiones_linea_base
  add constraint presentada_con_fecha check (estado <> 'presentada' or presentada_en is not null);

create function ambiente.presentacion_unica() returns trigger
language plpgsql as $$
begin
  if old.presentada_en is not null and new.presentada_en is distinct from old.presentada_en then
    raise exception 'ambiente.%: la versión ya se presentó a la AC', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger presentacion_unica before update on versiones_linea_base
  for each row execute function ambiente.presentacion_unica();

-- La aplicación (crm_app, ADR 0011) solo agrega presentaciones.
select plataforma.otorgar_a_app('presentaciones_ac', array['select', 'insert']);
