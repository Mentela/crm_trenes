// Fechas del avance del pedido en el orden de sus estados (T1-270; REQ-PLA-011; técnico 9.2.6; ADR 0016).
//
// Migración 0005 (T1-184): `orden_en_curso_tras_resolucion` (en_curso_en >= resuelto_en), `orden_listo_tras_en_curso`
// (listo_en >= en_curso_en), `orden_fallido_tras_lo_anterior` (fallido_en >= coalesce(listo_en, en_curso_en,
// resuelto_en)) y `orden_vencido_tras_listo` (vencido_en >= listo_en); y la 0003, que en_curso_en no retroceda entre
// reintentos (trigger `pedido_sin_retroceso`).
//
// Quien avanza el pedido escribe con su propio reloj (el worker en otra máquina o contenedor, la descarga en la API),
// pero la aprobación escribe `resuelto_en` con el `now()` de la base, y las demás fechas pueden venir de otro reloj:
// ese reloj puede ir atrás del de la base o del de quien escribió el estado anterior. Escribir el `ahora` del llamador
// tal cual choca con el `check` (desarrollo roto por eso, T1-270). Por eso cada fecha nueva se escribe como el máximo
// entre el `ahora` del llamador y las fechas de los estados anteriores, en el mismo `update` (sin leer y escribir en
// dos pasos). `greatest` de PostgreSQL ignora los nulos: un estado que no se pasó no cuenta.
import { sql } from "@crm/db";

/** en_curso_en del intento: no antes de la resolución ni del intento anterior (0005 y trigger de la 0003). */
export const enCursoEnOrden = (ahora: Date) => sql<Date>`greatest(${ahora}::timestamptz, en_curso_en, resuelto_en)`;

/** listo_en: no antes del último intento (`orden_listo_tras_en_curso`). */
export const listoEnOrden = (ahora: Date) => sql<Date>`greatest(${ahora}::timestamptz, en_curso_en)`;

/** fallido_en: no antes del estado del que viene, sea listo, en curso o aprobado (`orden_fallido_tras_lo_anterior`). */
export const fallidoEnOrden = (ahora: Date) =>
  sql<Date>`greatest(${ahora}::timestamptz, listo_en, en_curso_en, resuelto_en)`;

/** vencido_en: no antes de listo_en (`orden_vencido_tras_listo`). */
export const vencidoEnOrden = (ahora: Date) => sql<Date>`greatest(${ahora}::timestamptz, listo_en)`;
