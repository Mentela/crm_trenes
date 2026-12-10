---
id: T1-270
titulo: Exportación, prioridad máxima: en curso respeta el orden de fechas del pedido (desarrollo roto)
etapa: 1
modulo: modulos/exportacion
estado: hecha
depende: [T1-222, T1-184]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Desarrollo está roto. En CI, `apps/worker/src/exportacion/exportacionCompleta.test.ts` (REQ-PLA-011) falla con el check `orden_en_curso_tras_resolucion` (`en_curso_en >= resuelto_en`, `modulos/exportacion/db/migraciones/0005-fechas-en-orden-y-finitas.sql`, T1-184, PR #240) en `marcarEnCurso` (`src/aplicacion/avance.ts`).

Causa: la aprobación (y el ayudante de pruebas del worker) escribe `resuelto_en` con el `now()` de la base; `marcarEnCurso` escribía `en_curso_en = max(en_curso_en anterior, ahora)` con el reloj del llamador (el worker, otro proceso y otro contenedor), sin mirar `resuelto_en`. Si ese reloj va atrás del de la base (aunque sea milisegundos), el `update` viola el check. La combinación de #261 (T1-222) con el check de T1-184 lo dejó a la vista en CI. En local no se ve porque ese archivo de `apps/worker` levanta MinIO y se saltea sin la imagen.

## Criterio de aceptación

- Un test de `modulos/exportacion` contra PostgreSQL real, sin MinIO, reproduce el error: pedido aprobado con `resuelto_en` posterior al `ahora` del llamador → `marcarEnCurso` falla con `orden_en_curso_tras_resolucion` (rojo antes del arreglo).
- Sin aflojar ningún `check`: `en_curso_en` = max(ahora, en_curso_en anterior, resuelto_en); con el mismo motivo, `listo_en`, `fallido_en` (de `marcarFallido`, `fallarPedidoSinTerminar` y la falla por archivo de la descarga) y `vencido_en` respetan `orden_listo_tras_en_curso`, `orden_fallido_tras_lo_anterior` y `orden_vencido_tras_listo`. Cada fecha se calcula en el mismo `update` con `greatest` de PostgreSQL, con comentario que cita la 0005 / T1-184.
- Las guardas de T1-222 siguen coherentes (`update` condicional sobre `intentos` y `en_curso_en` truncado a ms) y el barrido de pedidos en curso calcula el tiempo máximo con el `en_curso_en` que quedó.
- Tests REQ-PLA-011 en `src/aplicacion/ordenDeFechas.test.ts`; los existentes pasan sin cambios.
- `pnpm verificar` pasa.

## Fuentes

- CI de `desarrollo` en `7c22fb7` (T1-222, #261): `exportacionCompleta.test.ts` rojo por `orden_en_curso_tras_resolucion`.
- `modulos/exportacion/db/migraciones/0005-fechas-en-orden-y-finitas.sql` (T1-184) y `0003-pedido-congelado-por-estado.sql` (trigger `pedido_sin_retroceso`).
- REQ-PLA-011; técnico 9.2.6; ADR 0016.

## Notas

- Humana: `modulos/exportacion` maneja el pedido de la exportación completa con los datos reservados.
- Plan y hecho (2026-12-10, agente autónomo):
  1. Test primero, `src/aplicacion/ordenDeFechas.test.ts` (reloj del llamador en 2020, aprobación con el `now()` de la base): 7 tests REQ-PLA-011 (en curso, reintento, listo, fallido desde aprobado y desde en curso, vencido, descarga sin archivo, barrido de en curso). Antes del arreglo, los 7 en rojo, con `violates check constraint "orden_en_curso_tras_resolucion"` y `"orden_fallido_tras_lo_anterior"`.
  2. `src/aplicacion/fechas.ts` (nuevo, no exportado por `index.ts`): `enCursoEnOrden`, `listoEnOrden`, `fallidoEnOrden`, `vencidoEnOrden`, expresiones `greatest(ahora, …)` sobre las columnas de los estados anteriores (PostgreSQL ignora los nulos). Las usan `marcarEnCurso`, `marcarListo`, `marcarFallido`, `marcarVencido`, `fallarPedidoSinTerminar` (`src/aplicacion/avance.ts`) y `fallarPorArchivo` (`src/aplicacion/descarga.ts`). `bloquear` ya no lee `en_curso_en`. `SPEC.md` actualizado.
  3. Verificación: los 7 nuevos en verde; `modulos/exportacion` completo; `pnpm verificar`.
