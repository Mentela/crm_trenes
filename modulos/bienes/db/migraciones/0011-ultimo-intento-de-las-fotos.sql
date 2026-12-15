-- La marca del último intento de carga de cada foto de una observación (T1-204; REQ-BIE-005; contrato 6.3.5).
--
-- Contrato 6.3.5: la oportunidad de observar es una sola y dura hasta el cierre del informe inicial; no se pierde por
-- un corte de la subida. Desde T1-204, reenviar una foto `pendiente` reusa su intención de carga (misma fila, misma
-- clave del almacén) y vuelve a subirla. La conciliación (T1-206) toma las pendientes viejas: tiene que contar la
-- antigüedad desde el último intento, no desde el registro, para no tomar una pendiente cuyo reintento acaba de
-- empezar. Por eso:
--   - `intentada_en` nace igual a `registrada_en` (la intención y su primer intento son el mismo instante);
--   - el reintento la adelanta, con la fila bloqueada, en la misma transacción que lo autoriza y lo audita;
--   - es el único cambio de una pendiente que sigue pendiente, y solo hacia adelante (un UPDATE que no la mueve se
--     rechaza, como cualquier otro cambio); `registrada_en` no cambia nunca.
-- Nada se borra: las filas que ya estaban toman `registrada_en` como su último intento.

alter table fotos_de_observacion add column intentada_en timestamptz;

-- `foto_se_guarda` no deja tocar una foto fuera de sus transiciones: se apaga solo para completar la marca de las filas
-- que ya estaban, dentro de la migración.
alter table fotos_de_observacion disable trigger foto_se_guarda;
update fotos_de_observacion set intentada_en = registrada_en;
alter table fotos_de_observacion enable trigger foto_se_guarda;

alter table fotos_de_observacion
  alter column intentada_en set not null,
  add constraint intento_despues_del_registro check (intentada_en >= registrada_en);

-- La conciliación busca las pendientes por la antigüedad de su último intento.
drop index fotos_de_observacion_pendientes;
create index fotos_de_observacion_pendientes on fotos_de_observacion (empresa_id, intentada_en)
  where estado = 'pendiente';

-- Toda foto nueva nace como intención de carga: `pendiente`, con su archivo, sin versión y con su primer intento en el
-- instante del registro (si no viene, lo pone la base).
create or replace function bienes.foto_nace_pendiente() returns trigger
language plpgsql as $$
begin
  new.intentada_en := coalesce(new.intentada_en, new.registrada_en);
  if new.estado <> 'pendiente' or new.archivo_clave is null or new.archivo_version is not null
     or new.intentada_en is distinct from new.registrada_en then
    raise exception 'bienes.%: una foto nace pendiente, con la clave de su archivo, sin versión y con su primer intento '
      'en el instante del registro', tg_table_name
      using errcode = 'check_violation',
            hint = 'Se registra la intención de carga, se sube al almacén y recién después se marca guardada';
  end if;
  return new;
end;
$$;

-- Los únicos cambios de una foto: de `pendiente` a `guardada`, con la versión del almacén; de `pendiente` a
-- `fallida`, sin versión; o, en un reintento, una pendiente que sigue pendiente con su último intento más adelante.
-- Todo lo demás queda igual.
create or replace function bienes.foto_se_guarda() returns trigger
language plpgsql as $$
begin
  if old.estado <> 'pendiente'
     or not ((new.estado = 'guardada' and new.archivo_version is not null
              and new.intentada_en = old.intentada_en)
             or (new.estado = 'fallida' and new.archivo_version is null
                 and new.intentada_en = old.intentada_en)
             or (new.estado = 'pendiente' and new.archivo_version is null
                 and new.intentada_en > old.intentada_en))
     or (new.id, new.observacion_id, new.empresa_id, new.huella, new.nombre, new.autor, new.capturada_en,
         new.registrada_por, new.registrada_en, new.secuencia, new.archivo_clave, new.tipo, new.tamano)
        is distinct from
        (old.id, old.observacion_id, old.empresa_id, old.huella, old.nombre, old.autor, old.capturada_en,
         old.registrada_por, old.registrada_en, old.secuencia, old.archivo_clave, old.tipo, old.tamano) then
    raise exception 'bienes.%: una foto solo pasa de pendiente a guardada (con la versión de su archivo) o a fallida, '
      'o adelanta su último intento mientras sigue pendiente', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
