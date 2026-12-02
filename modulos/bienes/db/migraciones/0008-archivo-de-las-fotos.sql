-- El archivo de cada foto de una observación, en el almacén con bloqueo de objetos (T1-135; REQ-BIE-005; contrato
-- 6.1.3, 6.1.5 y 6.3.5; ADR 0002). La huella deja de ser la que manda el cliente: es la que calcula el servidor con el
-- contenido que sube.
--
-- El almacén es COMPLIANCE: lo que llega no se borra. Por eso la carga deja rastro en la base ANTES de subir:
--   1. `pendiente`: la intención de carga, con la clave por empresa, observación y foto, el tipo, el tamaño y la huella
--      calculada. Nace autorizada y auditada; todavía sin versión del almacén.
--   2. Se sube el archivo a esa clave.
--   3. `guardada`: la fila se completa con la versión que devolvió el almacén. Es el único cambio que admite.
-- Si la subida falla, la fila queda `pendiente` para conciliar: un archivo que haya llegado al almacén se encuentra por
-- su clave. Una foto `pendiente` no es todavía una foto de la observación (no sale en sus lecturas), pero cuenta para
-- el tope de fotos y para no repetirla.
--   `fallida`: la conciliación la marca así cuando el archivo no llegó al almacén (la base no guarda el contenido, no
--      hay nada que reintentar). Es final, sin versión, y deja de ocupar la huella: la misma foto se vuelve a cargar
--      como una intención nueva, con otra clave, antes del cierre del informe inicial (contrato 6.3.5).
--
-- Las fotos cargadas antes de T1-135 eran solo metadatos (huella del cliente, sin archivo): quedan `guardada` y sin
-- archivo. Desde esta migración toda foto nueva nace `pendiente` con su archivo.

alter table fotos_de_observacion
  add column archivo_clave text check (btrim(archivo_clave) <> '' and length(archivo_clave) <= 512),
  add column archivo_version text check (btrim(archivo_version) <> '' and length(archivo_version) <= 1024),
  add column tipo text check (tipo in ('image/jpeg', 'image/png')),
  add column tamano bigint check (tamano > 0),
  -- Las filas que ya estaban (solo metadatos) quedan `guardada`; las nuevas nacen `pendiente` (default de abajo).
  add column estado text not null default 'guardada' constraint estado_conocido
    check (estado in ('pendiente', 'guardada', 'fallida'));

alter table fotos_de_observacion alter column estado set default 'pendiente';

alter table fotos_de_observacion
  -- Clave, tipo y tamaño van juntos: los tiene toda foto con archivo.
  add constraint archivo_completo check (num_nulls(archivo_clave, tipo, tamano) in (0, 3)),
  -- Pendiente: con su clave y sin versión (todavía no se subió).
  add constraint pendiente_sin_version
    check (estado <> 'pendiente' or (archivo_clave is not null and archivo_version is null)),
  -- Fallida: con su clave y sin versión (el archivo no llegó al almacén).
  add constraint fallida_sin_version
    check (estado <> 'fallida' or (archivo_clave is not null and archivo_version is null)),
  -- Guardada: con clave y versión, o sin ninguna de las dos (las de antes de T1-135).
  add constraint guardada_con_version
    check (estado <> 'guardada' or (archivo_clave is null) = (archivo_version is null)),
  -- Una clave nombra un solo archivo del almacén.
  add constraint una_foto_por_clave unique (archivo_clave);

-- La misma foto no se repite en una observación (0005), salvo una fallida: esa no ocupa la huella.
alter table fotos_de_observacion drop constraint una_foto_por_huella;
create unique index una_foto_por_huella on fotos_de_observacion (observacion_id, huella) where estado <> 'fallida';

-- La conciliación busca las pendientes.
create index fotos_de_observacion_pendientes on fotos_de_observacion (empresa_id, registrada_en)
  where estado = 'pendiente';

-- Toda foto nueva nace como intención de carga: `pendiente`, con su archivo y sin versión. Una foto sin archivo, o ya
-- `guardada`, saltearía el registro previo a la subida.
create function bienes.foto_nace_pendiente() returns trigger
language plpgsql as $$
begin
  if new.estado <> 'pendiente' or new.archivo_clave is null or new.archivo_version is not null then
    raise exception 'bienes.%: una foto nace pendiente, con la clave de su archivo y sin versión', tg_table_name
      using errcode = 'check_violation',
            hint = 'Se registra la intención de carga, se sube al almacén y recién después se marca guardada';
  end if;
  return new;
end;
$$;

create trigger foto_nace_pendiente before insert on fotos_de_observacion
  for each row execute function bienes.foto_nace_pendiente();

-- Los únicos cambios de una foto: de `pendiente` a `guardada`, con la versión del almacén, o de `pendiente` a
-- `fallida`, sin versión. Todo lo demás queda igual.
create function bienes.foto_se_guarda() returns trigger
language plpgsql as $$
begin
  if old.estado <> 'pendiente'
     or not ((new.estado = 'guardada' and new.archivo_version is not null)
             or (new.estado = 'fallida' and new.archivo_version is null))
     or (new.id, new.observacion_id, new.empresa_id, new.huella, new.nombre, new.autor, new.capturada_en,
         new.registrada_por, new.registrada_en, new.secuencia, new.archivo_clave, new.tipo, new.tamano)
        is distinct from
        (old.id, old.observacion_id, old.empresa_id, old.huella, old.nombre, old.autor, old.capturada_en,
         old.registrada_por, old.registrada_en, old.secuencia, old.archivo_clave, old.tipo, old.tamano) then
    raise exception 'bienes.%: una foto solo pasa de pendiente a guardada (con la versión de su archivo) o a fallida',
      tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

drop trigger constancia_inmutable on fotos_de_observacion;
create trigger foto_se_guarda before update on fotos_de_observacion
  for each row execute function bienes.foto_se_guarda();

-- La aplicación (crm_app, ADR 0011) lee, agrega y completa la carga; el trigger de arriba acota el cambio.
select plataforma.otorgar_a_app('fotos_de_observacion', array['select', 'insert', 'update']);
