-- Pedido de exportación: las fechas respetan el orden de los estados y ninguna es infinita (T1-184; REQ-PLA-011).
-- Técnico 9.2.6: el pedido es la constancia de quién pidió, quién aprobó, cuándo corrió y qué se entregó; ADR 0016.
-- No edita las migraciones ya integradas: suma `check` con `add constraint`.
--
-- 1. Orden entre estados. La 0003 ya exige resuelto_en >= pedido_en (`resuelto_despues_de_pedido`) y que en_curso_en
--    no retroceda entre reintentos (el trigger). Faltaba ordenar las demás, cuando están cargadas:
--      orden_en_curso_tras_resolucion   en_curso_en >= resuelto_en
--      orden_listo_tras_en_curso        listo_en    >= en_curso_en
--      orden_fallido_tras_lo_anterior   fallido_en  >= la fecha del estado del que viene: listo_en si llegó a listo
--                                       (listo → fallido por archivo no disponible, T1-149), si no en_curso_en si
--                                       entró en curso, si no resuelto_en (aprobado → fallido)
--      orden_vencido_tras_listo         vencido_en  >= listo_en
--    Con una fecha nula el `check` da null y pasa: cada estado ya exige las suyas (`en_curso_con_intento`,
--    `listo_con_archivo`, `fallido_con_motivo`, `vencido_con_fecha`, `resolucion_completa`).
--
-- 2. Fechas finitas. PostgreSQL acepta 'infinity' y '-infinity' en timestamptz: un pedido que nunca vence
--    (vence_el = 'infinity') o que se resolvió antes de todo. `fechas_finitas` exige isfinite(...) en todas las
--    columnas de fecha (pedido_en, resuelto_en, en_curso_en, vence_el, listo_en, fallido_en, vencido_en); isfinite de
--    un nulo es nulo y pasa. PostgreSQL evalúa los `check` de una fila por orden alfabético de nombre: `fechas_finitas`
--    va antes que los `orden_*` y que `resuelto_despues_de_pedido`, así que un '-infinity' se informa como fecha
--    infinita y no como fuera de orden.
--
-- Errores: 23514 (check_violation). El trigger before update (`pedido_sin_retroceso`, 42501) corre antes que los
-- `check`: lo que ya prohibía sigue dando 42501.
--
-- Si hay filas que no cumplen un `check` nuevo, la migración falla con un mensaje claro: no las corrige sola.

do $$
declare
  n integer;
begin
  select count(*) into n from pedidos
   where not isfinite(pedido_en) or not isfinite(resuelto_en) or not isfinite(en_curso_en)
      or not isfinite(vence_el) or not isfinite(listo_en) or not isfinite(fallido_en) or not isfinite(vencido_en);
  if n > 0 then
    raise exception 'exportacion.pedidos: % pedido(s) con fechas infinitas (infinity o -infinity)', n
      using errcode = 'check_violation',
            hint = 'Se corrigen a mano antes de migrar (T1-184)';
  end if;

  select count(*) into n from pedidos
   where en_curso_en < resuelto_en
      or listo_en < en_curso_en
      or fallido_en < coalesce(listo_en, en_curso_en, resuelto_en)
      or vencido_en < listo_en;
  if n > 0 then
    raise exception 'exportacion.pedidos: % pedido(s) con fechas fuera del orden de los estados', n
      using errcode = 'check_violation',
            hint = 'Se corrigen a mano antes de migrar (T1-184)';
  end if;
end;
$$;

alter table pedidos
  add constraint fechas_finitas check (
    isfinite(pedido_en) and isfinite(resuelto_en) and isfinite(en_curso_en) and isfinite(vence_el)
    and isfinite(listo_en) and isfinite(fallido_en) and isfinite(vencido_en)),
  add constraint orden_en_curso_tras_resolucion check (en_curso_en >= resuelto_en),
  add constraint orden_listo_tras_en_curso check (listo_en >= en_curso_en),
  add constraint orden_fallido_tras_lo_anterior check (fallido_en >= coalesce(listo_en, en_curso_en, resuelto_en)),
  add constraint orden_vencido_tras_listo check (vencido_en >= listo_en);
