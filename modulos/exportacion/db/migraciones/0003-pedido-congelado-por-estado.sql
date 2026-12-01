-- Pedido de exportación completa: congelado por estado y cuatro ojos sin variantes del id (T1-166; REQ-PLA-011).
-- Técnico 9.2.6: el pedido es la constancia de quién pidió, quién aprobó y qué se entregó; ADR 0016; cuatro ojos,
-- plan/decisiones.md (2026-11-30). No edita la 0002 ya integrada: reemplaza `pedido_sin_retroceso` con todo lo que
-- controlaba más lo nuevo, y suma `check` con `add constraint`.
--
-- 1. Congelado por estado. Cada transición escribe solo las columnas de su estado destino; las demás no cambian:
--      pedido → aprobado | rechazado   la resolución (resuelto_por, resuelto_por_empresa, resuelto_en,
--                                      motivo_de_resolucion)
--      → en-curso (y cada reintento)   en_curso_en e intentos: intentos = old.intentos + 1 y en_curso_en no retrocede
--      en-curso → listo                clave, version, vence_el, manifiesto y listo_en (nulos hasta ahí)
--      → fallido                       motivo_de_falla y fallido_en
--      listo → vencido                 vencido_en
--    Una vez fijadas no vuelven a cambiar. en_curso_en e intentos son la excepción mientras el pedido puede
--    reintentarse; desde listo, rechazado o vencido quedan congeladas también (solo cambian al entrar en en-curso).
--
-- 2. Cuatro ojos sin variantes del id. El trigger compara lower(btrim(resuelto_por)) con lower(btrim(pedido_por)):
--    " Usuario:Ana" no aprueba el pedido de "usuario:ana". Y un `check` de formato en pedido_por y resuelto_por: el
--    id es el `sub` del verificador de @crm/identidad tal cual, sin espacios al borde y en minúsculas, con solo
--      ^[a-z0-9][a-z0-9._:@-]*$   y a lo sumo 255 caracteres
--    Alcanza para los uuid de Keycloak (6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a01), los de usuarios federados de Keycloak
--    (f:<proveedor>:<usuario>) y los ids de prueba (usuario:ana, usuario:u-conc-a). Una variante del id en un insert da
--    23514 (el `check`); el caso de uso ya responde 403 antes de llegar a la base.
--
-- 3. Fechas y archivo en su estado. resuelto_en >= pedido_en. El archivo (clave, version, vence_el, manifiesto,
--    listo_en) es nulo mientras el pedido no llegó a listo. El `check` cubre solo pedido, aprobado, rechazado y
--    en-curso: no ve de qué estado viene la fila, y uno sobre fallido rompería el listo → fallido de T1-149, que
--    conserva clave, version y manifiesto. El nulo del fallido que viene de aprobado o en-curso lo exige el trigger.
--
-- Errores: 42501 (insufficient_privilege) para lo que el trigger no permite (volver atrás, escribir columnas de otro
-- estado, cambiar lo congelado, resolver el pedido propio); 23514 (check_violation) para lo incoherente o incompleto.
-- El trigger before update corre antes que los `check`.
--
-- Si hay filas que no cumplen un `check` nuevo, la migración falla con un mensaje claro: no las corrige sola.

do $$
declare
  n integer;
begin
  select count(*) into n from pedidos
   where not (pedido_por = btrim(pedido_por) and pedido_por = lower(pedido_por)
              and pedido_por ~ '^[a-z0-9][a-z0-9._:@-]*$' and length(pedido_por) <= 255)
      or not (resuelto_por = btrim(resuelto_por) and resuelto_por = lower(resuelto_por)
              and resuelto_por ~ '^[a-z0-9][a-z0-9._:@-]*$' and length(resuelto_por) <= 255);
  if n > 0 then
    raise exception 'exportacion.pedidos: % pedido(s) con pedido_por o resuelto_por fuera del formato de un sub', n
      using errcode = 'check_violation',
            hint = 'Sin espacios al borde, en minúsculas y solo [a-z0-9._:@-]: se corrigen a mano antes de migrar (T1-166)';
  end if;

  select count(*) into n from pedidos where resuelto_en < pedido_en;
  if n > 0 then
    raise exception 'exportacion.pedidos: % pedido(s) resueltos antes de pedidos (resuelto_en < pedido_en)', n
      using errcode = 'check_violation',
            hint = 'Se corrigen a mano antes de migrar (T1-166)';
  end if;

  select count(*) into n from pedidos
   where estado in ('pedido', 'aprobado', 'rechazado', 'en-curso')
     and num_nonnulls(clave, version, vence_el, manifiesto, listo_en) > 0;
  if n > 0 then
    raise exception 'exportacion.pedidos: % pedido(s) con archivo cargado sin haber llegado a listo', n
      using errcode = 'check_violation',
            hint = 'Se corrigen a mano antes de migrar (T1-166)';
  end if;
end;
$$;

alter table pedidos
  add constraint pedido_por_formato_de_sub check (
    pedido_por = btrim(pedido_por) and pedido_por = lower(pedido_por)
    and pedido_por ~ '^[a-z0-9][a-z0-9._:@-]*$' and length(pedido_por) <= 255),
  add constraint resuelto_por_formato_de_sub check (
    resuelto_por = btrim(resuelto_por) and resuelto_por = lower(resuelto_por)
    and resuelto_por ~ '^[a-z0-9][a-z0-9._:@-]*$' and length(resuelto_por) <= 255),
  add constraint resuelto_despues_de_pedido check (resuelto_en >= pedido_en),
  add constraint archivo_solo_desde_listo check (
    estado not in ('pedido', 'aprobado', 'rechazado', 'en-curso')
    or num_nonnulls(clave, version, vence_el, manifiesto, listo_en) = 0);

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
          or (old.estado = 'listo' and new.estado = 'vencido')) then
    raise exception 'exportacion.%: el pedido % no pasa de % a %', tg_table_name, old.id, old.estado, new.estado
      using errcode = 'insufficient_privilege',
            hint = 'pedido → aprobado | rechazado; aprobado → en-curso | fallido; en-curso → en-curso | listo | fallido; listo → vencido';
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

  -- Fallido (solo desde aprobado o en curso, por la tabla de arriba) guarda por qué.
  if new.estado = 'fallido' and btrim(coalesce(new.motivo_de_falla, '')) = '' then
    raise exception 'exportacion.%: la falla del pedido % lleva su motivo', tg_table_name, old.id
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;
