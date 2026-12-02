-- Pedido de exportación: el archivo que falta antes de vencer (T1-149; REQ-PLA-011; técnico 9.2.6; ADR 0016).
--
-- La descarga (GET /exportacion/pedidos/:id/descarga) consulta al almacén si el archivo sigue ahí. Si el pedido está
-- `listo`, no venció y el archivo falta (la versión se borró antes de `vence_el`), el pedido pasa a `fallido` con el
-- motivo `archivo-no-disponible`: no es un vencimiento, y dejarlo `listo` prometería un archivo que no existe.
--
-- No edita la 0003 ya integrada: reemplaza `exportacion.pedido_sin_retroceso()` con todo lo de T1-147 y T1-166 y suma
-- una sola excepción a la tabla de transiciones:
--
--   listo → fallido   solo con motivo_de_falla = 'archivo-no-disponible' (exacto) y su fallido_en; la clave, la
--                     versión, el vencimiento y el manifiesto quedan como estaban (los congela el mismo trigger).
--
-- Con cualquier otro motivo, o sin motivo, `listo` → `fallido` sigue fallando con 42501, como en T1-147: el trabajo no
-- falla un pedido ya entregado. `rechazado` y `vencido` → `fallido` no cambian.
--
-- Suma además el índice del barrido diario `exportacion.vencer-pedidos` (los `listo` por `vence_el`).

create index pedidos_listos_por_vencimiento on pedidos (vence_el) where estado = 'listo';

-- ADR 0016 y plan/decisiones.md (cuatro ojos): congelados, transiciones válidas, cada transición escribe solo lo de
-- su estado y la resolución la hace otra persona.
create or replace function exportacion.pedido_sin_retroceso() returns trigger
language plpgsql as $$
begin
  -- Lo que define el pedido no cambia nunca.
  if (new.id, new.empresa_id, new.pedido_por, new.alcance, new.incluye_reservados, new.motivo, new.pedido_en)
     is distinct from
     (old.id, old.empresa_id, old.pedido_por, old.alcance, old.incluye_reservados, old.motivo, old.pedido_en) then
    raise exception 'exportacion.%: no cambian la empresa, quién lo pidió, el alcance, los reservados, el motivo ni la fecha del pedido %',
      tg_table_name, old.id
      using errcode = 'insufficient_privilege';
  end if;

  -- La resolución se escribe solo al salir de `pedido`; después queda fijada.
  if old.estado <> 'pedido'
     and (new.resuelto_por, new.resuelto_por_empresa, new.resuelto_en, new.motivo_de_resolucion)
         is distinct from (old.resuelto_por, old.resuelto_por_empresa, old.resuelto_en, old.motivo_de_resolucion) then
    raise exception 'exportacion.%: la resolución del pedido % ya está fijada', tg_table_name, old.id
      using errcode = 'insufficient_privilege';
  end if;

  -- El archivo se escribe solo en en-curso → listo (hasta ahí es nulo); después queda fijado.
  if not (old.estado = 'en-curso' and new.estado = 'listo')
     and (new.clave, new.version, new.vence_el, new.manifiesto, new.listo_en)
         is distinct from (old.clave, old.version, old.vence_el, old.manifiesto, old.listo_en) then
    raise exception 'exportacion.%: el archivo del pedido % (clave, versión, vencimiento, manifiesto y fecha) se fija solo al quedar listo',
      tg_table_name, old.id
      using errcode = 'insufficient_privilege';
  end if;

  -- La falla se escribe solo al pasar a fallido; el vencimiento, solo al pasar a vencido.
  if new.estado <> 'fallido'
     and (new.motivo_de_falla, new.fallido_en) is distinct from (old.motivo_de_falla, old.fallido_en) then
    raise exception 'exportacion.%: la falla del pedido % se fija solo al pasar a fallido', tg_table_name, old.id
      using errcode = 'insufficient_privilege';
  end if;
  if new.estado <> 'vencido' and new.vencido_en is distinct from old.vencido_en then
    raise exception 'exportacion.%: el vencimiento del pedido % se fija solo al pasar a vencido', tg_table_name, old.id
      using errcode = 'insufficient_privilege';
  end if;

  -- El trabajo (en_curso_en e intentos) se escribe solo al entrar en en-curso, y nunca hacia atrás.
  if new.estado <> 'en-curso'
     and (new.en_curso_en, new.intentos) is distinct from (old.en_curso_en, old.intentos) then
    raise exception 'exportacion.%: los intentos del pedido % cambian solo al entrar en curso', tg_table_name, old.id
      using errcode = 'insufficient_privilege';
  end if;
  if new.estado = 'en-curso'
     and (new.intentos < old.intentos or new.en_curso_en < old.en_curso_en) then
    raise exception 'exportacion.%: el pedido % no baja sus intentos ni atrasa la fecha del último', tg_table_name,
      old.id
      using errcode = 'insufficient_privilege';
  end if;

  -- Solo las transiciones válidas, nunca hacia atrás. Ningún estado pasa a sí mismo salvo el reintento en curso.
  if not ((old.estado = 'pedido' and new.estado in ('aprobado', 'rechazado'))
          or (old.estado = 'aprobado' and new.estado in ('en-curso', 'fallido'))
          or (old.estado = 'en-curso' and new.estado in ('en-curso', 'listo', 'fallido'))
          or (old.estado = 'listo' and new.estado = 'vencido')
          -- T1-149: la única excepción. La descarga encontró que el archivo falta antes de vencer: solo con este
          -- motivo exacto (sin espacios ni mayúsculas de más). `is not distinct from` para que un motivo nulo no pase.
          or (old.estado = 'listo' and new.estado = 'fallido'
              and new.motivo_de_falla is not distinct from 'archivo-no-disponible')) then
    raise exception 'exportacion.%: el pedido % no pasa de % a %', tg_table_name, old.id, old.estado, new.estado
      using errcode = 'insufficient_privilege',
            hint = 'pedido → aprobado | rechazado; aprobado → en-curso | fallido; en-curso → en-curso | listo | fallido; listo → vencido; listo → fallido solo con archivo-no-disponible';
  end if;

  -- Cada entrada en `en-curso` (la primera y cada reintento) suma exactamente un intento: ni salta ni se queda.
  if new.intentos <> old.intentos + (case when new.estado = 'en-curso' then 1 else 0 end) then
    raise exception 'exportacion.%: cada entrada en curso suma un intento, y solo ella (pedido %)', tg_table_name,
      old.id
      using errcode = 'check_violation';
  end if;

  -- Al resolver: cuatro ojos (otra persona, no nula y no una variante del mismo id, de la misma empresa), con fecha;
  -- el rechazo, con motivo.
  if old.estado = 'pedido' then
    if new.resuelto_por is null
       or lower(btrim(new.resuelto_por)) is not distinct from lower(btrim(new.pedido_por)) then
      raise exception 'exportacion.%: el pedido % lo resuelve otra persona, no quien lo pidió', tg_table_name, old.id
        using errcode = 'insufficient_privilege',
              hint = 'Cuatro ojos: aprueba o rechaza otra persona con rol administracion de la misma empresa';
    end if;
    if new.resuelto_por_empresa is distinct from new.empresa_id then
      raise exception 'exportacion.%: quien resuelve el pedido % es de su misma empresa', tg_table_name, old.id
        using errcode = 'check_violation';
    end if;
    if new.resuelto_en is null then
      raise exception 'exportacion.%: la resolución del pedido % lleva su fecha', tg_table_name, old.id
        using errcode = 'check_violation';
    end if;
    if new.estado = 'rechazado' and btrim(coalesce(new.motivo_de_resolucion, '')) = '' then
      raise exception 'exportacion.%: el rechazo del pedido % lleva su motivo', tg_table_name, old.id
        using errcode = 'check_violation';
    end if;
  end if;

  -- Fallido (desde aprobado o en curso, o desde listo por archivo-no-disponible, por la tabla de arriba) guarda por qué.
  if new.estado = 'fallido' and btrim(coalesce(new.motivo_de_falla, '')) = '' then
    raise exception 'exportacion.%: la falla del pedido % lleva su motivo', tg_table_name, old.id
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;
