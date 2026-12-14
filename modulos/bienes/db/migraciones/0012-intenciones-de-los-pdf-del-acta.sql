-- La intención de cada PDF del acta del inventario inicial y de sus comunicaciones, registrada antes de subirlo (T1-217;
-- REQ-BIE-006; contrato 5.4.2 y 34.3; ADR 0017, A + D; ADR 0002).
--
-- `cargarActaDelInventarioInicial` y `registrarComunicacionDeLaHuella` (T1-167) suben el PDF al almacén COMPLIANCE
-- antes de abrir la transacción que inserta el acta o la comunicación. Si esa transacción falla (por ejemplo, dos cargas
-- del acta a la vez: la segunda da 409), el PDF queda en el almacén y nada en la base lo nombra. No se puede borrar
-- (ADR 0002): se marca. Con la forma de las fotos pendientes (`0008-archivo-de-las-fotos.sql`, T1-135):
--   `pendiente`: la intención, registrada en una transacción corta antes de subir: inventario, empresa, línea, tipo
--      (`acta` o `constancia-de-envio`), la clave del archivo, su huella, su tamaño, quién y cuándo.
--   `asentada`: la transacción que inserta el acta o la comunicación la marca así; o la conciliación, si encuentra que
--      una fila la nombra (la transacción se confirmó y la marca no).
--   `huerfana`: la conciliación encontró el archivo en el almacén y ninguna fila lo nombra. El archivo queda ahí
--      (retención COMPLIANCE); la auditoría guarda la versión y la huella encontradas.
--   `fallida`: la conciliación no encontró el archivo (la subida no llegó).
-- Las tres son finales. Un PDF huérfano no es parte del acta: la verificación del inventario no lo mira.

create table intenciones_de_pdf_del_acta (
  id text primary key check (id ~ '^ipa_[0-9a-f-]{36}$'),
  inventario_id text not null references inventarios_iniciales (id),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  tipo text not null check (tipo in ('acta', 'constancia-de-envio')),
  -- El acta (`aii_…`) o la comunicación (`chi_…`) que la va a nombrar: la clave del archivo lleva ese id.
  documento_id text not null check (documento_id ~ '^(aii|chi)_[0-9a-f-]{36}$'),
  archivo_clave text not null check (btrim(archivo_clave) <> '' and length(archivo_clave) <= 512),
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  tamano bigint not null check (tamano > 0),
  registrada_por text not null check (registrada_por <> ''),
  registrada_en timestamptz not null,
  estado text not null default 'pendiente' constraint estado_conocido
    check (estado in ('pendiente', 'asentada', 'huerfana', 'fallida')),
  constraint tipo_del_documento check ((tipo = 'acta') = (documento_id like 'aii\_%')),
  -- Una clave nombra un solo archivo del almacén.
  constraint una_intencion_por_clave unique (archivo_clave)
);

create index intenciones_de_pdf_del_acta_por_linea on intenciones_de_pdf_del_acta (empresa_id, linea);
-- La conciliación busca las pendientes más viejas.
create index intenciones_de_pdf_del_acta_pendientes on intenciones_de_pdf_del_acta (registrada_en)
  where estado = 'pendiente';

-- Toda intención nace `pendiente`.
create function bienes.intencion_de_pdf_nace_pendiente() returns trigger
language plpgsql as $$
begin
  if new.estado <> 'pendiente' then
    raise exception 'bienes.%: una intención de PDF nace pendiente', tg_table_name
      using errcode = 'check_violation',
            hint = 'Se registra la intención, se sube al almacén y la transacción del acta o la comunicación la asienta';
  end if;
  return new;
end;
$$;

create trigger intencion_de_pdf_nace_pendiente before insert on intenciones_de_pdf_del_acta
  for each row execute function bienes.intencion_de_pdf_nace_pendiente();

-- El único cambio: de `pendiente` a `asentada`, `huerfana` o `fallida`. Todo lo demás queda igual.
create function bienes.intencion_de_pdf_se_concilia() returns trigger
language plpgsql as $$
begin
  if old.estado <> 'pendiente'
     or new.estado not in ('asentada', 'huerfana', 'fallida')
     or (new.id, new.inventario_id, new.empresa_id, new.linea, new.tipo, new.documento_id, new.archivo_clave,
         new.huella, new.tamano, new.registrada_por, new.registrada_en)
        is distinct from
        (old.id, old.inventario_id, old.empresa_id, old.linea, old.tipo, old.documento_id, old.archivo_clave,
         old.huella, old.tamano, old.registrada_por, old.registrada_en) then
    raise exception 'bienes.%: una intención de PDF solo pasa de pendiente a asentada, huerfana o fallida',
      tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger intencion_de_pdf_se_concilia before update on intenciones_de_pdf_del_acta
  for each row execute function bienes.intencion_de_pdf_se_concilia();

create trigger rechazar_borrado before delete on intenciones_de_pdf_del_acta
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on intenciones_de_pdf_del_acta
  for each statement execute function bienes.rechazar_borrado();

-- La aplicación (crm_app, ADR 0011) lee, registra y marca; el trigger de arriba acota el cambio.
select plataforma.otorgar_a_app('intenciones_de_pdf_del_acta', array['select', 'insert', 'update']);
