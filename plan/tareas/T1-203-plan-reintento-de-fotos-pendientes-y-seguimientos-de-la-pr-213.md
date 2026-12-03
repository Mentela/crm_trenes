---
id: T1-203
titulo: Plan: reintento de fotos pendientes en bienes y seguimientos de la revisión de la PR 213
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Abrir las tareas que salen de la revisión de la PR #213 (T1-135, fotos de las observaciones de bienes en el almacén), decididas en la sesión de revisión del 2026-12-02 por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación»). No toca código.

## Criterio de aceptación

- T1-204 (`modulos/bienes`, automática): reenviar una foto `pendiente` reusa su intención de carga (reintento idempotente por huella) y autoriza cambiar `modulos/bienes/src/http/observaciones.test.ts`, líneas 603 a 608; el alta distingue los 404, 409 y 422 del paso 3; test del informe conjunto cerrado con solo las fotos guardadas; tope configurable de observaciones por bien.
- T1-205 (`plataforma/archivos`, humana): `Almacen.consultar(clave)` para saber si un archivo llegó, con su versión y su huella.
- T1-206 (`modulos/bienes`, humana): caso de uso de conciliación de las pendientes y su tarea programada exportada por `@crm/bienes/worker`.
- T1-207 (`apps/worker`, humana): el worker arma el almacén y registra la tarea de T1-206.
- `plan/decisiones.md`: fila «Reenvío de una foto pendiente» en «Aceptadas por delegación» y fila del límite de frecuencia en «Pendientes de revisar».
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisión de la PR #213 (T1-135), sesión del 2026-12-02: un hallazgo medio (reintento) y tres bajos (errores del alta, test del informe, tope y frecuencia), más la conciliación de las pendientes que T1-135 dejó como seguimiento.
- Verificado contra `origin/desarrollo` (`231e04c`, con la PR #213 integrada): `modulos/bienes/src/aplicacion/observaciones.ts`, `fotos.ts`, `informeConjunto.ts`, `src/dominio/observacion.ts`, `src/worker.ts`, `src/http/observaciones.test.ts` y `informesConjuntos.test.ts`, `db/migraciones/0008-archivo-de-las-fotos.sql`; `plataforma/archivos/src/almacen.ts`, `exportaciones.ts` y `configuracion.ts`; `apps/worker/src/registro.ts`, `composicion.ts` y `package.json`; `apps/api/src/composicion.ts`.

## Notas

- Creada el 2026-12-02; `hecha` al integrarse.
- La sesión pidió el reintento en T1-136, pero T1-136 es de `apps/api`: por un módulo por tarea va en T1-204.
- La PR #213 ya está integrada (`231e04c`), así que T1-204 no hereda la marca humana de T1-135 (en la revisión de la PR #220 pasó a humana; ver `plan/decisiones.md`, 2026-12-02). La conciliación necesita saber si un archivo llegó al almacén sin conocer su versión, y el puerto `Almacen` no lo permite: por eso T1-205 (`plataforma/archivos`, siempre humana), y por T0-30 inst. 9 y el ADR 0012 T1-206 y T1-207, que dependen de ella, también son humanas.
- Siguiendo el patrón de exportación (T1-149 exporta la tarea desde el módulo y T1-126 la registra en `apps/worker`), el caso de uso y la fábrica de la tarea van en una tarea de bienes aparte (T1-206) y no en T1-204.
- No toca código, archivos de control ni `docs/fuentes/`.
- Revisión de la PR #220: el hallazgo grave (el reloj de REQ-BIE-003 no corre en el worker porque `apps/worker/src/registro.ts` usa `tareasDeBienes = []` y nunca monta `crearTareasDeBienes({ firmaDelContrato })`, y `ConcesionDelWorker` no tiene la fecha de firma del contrato) y los medios (carrera entre el reintento de T1-204 y la conciliación de T1-206 por `registrada_en` inmutable; T1-205 autorizada a tocar `modulos/bienes`; la conciliación de T1-206 más floja que `exigirObservable`) son correcciones de plan: no se corrigen en esta rama y quedan para la sesión del orquestador (tarea nueva de `apps/worker` prioritaria, estado de REQ-BIE-003 y ajustes de T1-204, T1-205 y T1-206).
