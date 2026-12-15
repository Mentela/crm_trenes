---
id: T1-322
titulo: Plan: seguimientos de las PR #326 a #335 (alcance actual en la estadística por convenio, índice de los relojes vencidos ya alertados y tope de páginas de las anclas como manipulación)
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Cargar en el plan lo que dejaron las revisiones independientes de las PR #326 a #335 del 2026-12-15, con la decisión que la sesión de revisión tomó por delegación de Lorenzo. Las PR #329 (T1-171), #332 (T1-141), #334 (T1-118) y #335 (T1-178) ya están integradas en `desarrollo` (`8eb284f`): las citas van al código integrado. Las #326 (T1-284), #327 (T1-302), #330 (T1-317) y #331 (T1-309) todavía no: sus citas van a la rama `tarea/<id>` de cada una. No toca código ni archivos de control.

## Criterio de aceptación

- Tareas nuevas, una por módulo, con criterios verificables y tests con el requisito en el título:
  - [T1-323](T1-323-sucesos-la-estadistica-por-convenio-exige-el-alcance-actual-del-suceso-ademas-del-de-la-foto-al-corte.md) (`modulos/sucesos`, automática, depende de T1-141): la estadística por convenio exige el alcance actual del suceso (join con `sucesos.sucesos as s` y `condicionDe` sobre `s`) además del de la foto al corte, como la exportación; test REQ-SUC-028 de un usuario restringido a `c3` que deja de ver un suceso movido a `c14` con un corte anterior al movimiento, y de uno con toda la línea que sigue viendo la cifra reproducible; `SPEC.md` dice que la estadística es reproducible al corte para un alcance fijo. De seguridad (#332).
  - [T1-324](T1-324-sucesos-el-indice-de-los-relojes-de-24-horas-deja-afuera-los-vencidos-ya-alertados.md) (`modulos/sucesos`, automática, depende de T1-171): marca en `relojes_del_suceso` del reloj que ya tiene la alerta de vencido, escrita en la transacción del sublote, sumada al predicado del índice por cursor en una migración nueva; test que mide con `EXPLAIN` o conteo que la consulta no visita los vencidos ya alertados. De rendimiento (#329).
  - [T1-325](T1-325-archivos-pasar-el-tope-de-paginas-de-las-anclas-lanza-un-error-con-codigo-propio.md) (`plataforma/archivos`, humana, depende de T1-309): pasar el tope de páginas del listado de anclas lanza un `ErrorDeDominio` con código propio y exportado, sin cambiar el fail-closed. De seguridad e integridad (#331).
  - [T1-326](T1-326-auditoria-leeranclajes-clasifica-el-tope-de-paginas-de-las-anclas-como-manipulacion.md) (`plataforma/auditoria`, humana, depende de T1-325): `leerAnclajes` clasifica ese error como `manipulacion` y no como `almacen`. De seguridad e integridad (#331).
- [`plan/handoff-cierre.md`](../handoff-cierre.md), sección e (deuda técnica): seis filas al final, de las #327, #326, #335, #334, #330 y #331.
- [`plan/decisiones.md`](../decisiones.md), «Aceptadas por delegación», fila al final: el alcance actual prima sobre la reproducibilidad de la estadística por convenio (T1-323).
- [`plan/handoff-cierre.md`](../handoff-cierre.md), sección a, fila al final: la misma decisión, confirmada por la sesión de revisión por delegación (gana lo más restrictivo de los dos alcances).
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisiones independientes del 2026-12-15 de las PR #326 (T1-284), #327 (T1-302), #329 (T1-171), #330 (T1-317), #331 (T1-309), #332 (T1-141), #334 (T1-118) y #335 (T1-178), y decisión de la sesión de revisión, por delegación de Lorenzo, sobre la #332.
- Código leído en `origin/desarrollo` (`8eb284f`): `modulos/sucesos/src/aplicacion/convenios.ts`, `aplicacion/exportacion.ts`, `aplicacion/alertasDeRelojes.ts` y su test, `aplicacion/sucesos.ts`, `src/http/convenios.test.ts`, `src/http/pedidosYPaso.ts`, `src/http/esquemasDeSucesos.ts`, `src/entorno.test-utils.ts`, `db/migraciones/0002`, `0018` y `0019`, y `SPEC.md`; `plataforma/auditoria/src/anclajes.ts` y `terceros.ts`. En las ramas sin integrar: `plataforma/archivos/src/s3.ts`, `anclas.ts`, `anclas.test.ts` y la tarea de T1-309 (`origin/tarea/T1-309`, `0eefa2b`); `plataforma/auditoria/src/ancla.test.ts` (`origin/tarea/T1-302`); `apps/api/src/app.ts` y `topesAntesDeParsear.ts` (`origin/tarea/T1-317`); la tarea de T1-284 (`origin/tarea/T1-284`).

## Notas

- **Requisito de T1-323:** REQ-SUC-028 (accidentes con trenes de pasajeros: estadísticas e informe), el de la estadística por convenio; los tests de la estadística de T1-141 ya lo nombran.
- **T1-323 es automática:** la decisión de fondo (el alcance actual prima) la tomó la sesión de revisión por delegación y queda en `plan/decisiones.md`; la tarea cambia una consulta del módulo sin cambiar tests existentes.
- **T1-325 y T1-326 son humanas:** zonas marcadas (`plataforma/archivos`, como T1-309 y T1-315; `plataforma/auditoria`, como T1-302), y dependen de una humana (ADR 0012 §1). Van separadas por la regla de un módulo por tarea; auditoría reconoce el error por el `codigo` de `ErrorDeDominio`, sin depender de `@crm/archivos`. En la verificación para terceros la respuesta al cliente no cambia (mismo 503, ADR 0021, puntos 3 y 5): cambia la causa que queda en `cause` y en el log.
- **T1-324:** la migración toma el siguiente número libre del directorio al tomar la tarea (hoy `0020`; ninguna rama `tarea/*` tiene una `0020` en `modulos/sucesos`). Al leer `aplicacion/sucesos.ts` apareció que la edición del suceso recalcula `vence` de un reloj abierto (`:571-581`): la tarea tiene que decir qué hace con la marca en ese caso.
- **Filas de la sección e de PR sin integrar (#326, #327, #330 y #331):** se anotan ahí y no se tocan sus tareas ni sus ramas. La de la #326 corrige la nota «Hecho» de T1-284 (`plan/tareas/T1-284-…`, línea 42 en `tarea/T1-284`): el test da de alta el bien en Belgrano y lo pasa a San Martín, no «de la concesionaria en Urquiza».
- Para no chocar con la PR de plan #328 (T1-320, crea T1-321), las filas nuevas van al final de cada tabla, sin reordenar ni editar las existentes.
- Ids: T1-322 a T1-326. El siguiente libre es T1-327.
- **Revisión de la PR #338 (pendiente para la sesión del orquestador):** T1-325 se contradice: pide que el tope de páginas lance un `ErrorDeDominio` y que el test de `plataforma/archivos/src/anclas.test.ts:426` (en `tarea/T1-309`) siga pasando tal cual, pero ese test afirma en `:445` `not.toBeInstanceOf(ErrorDeDominio)`, y los errores del bucket son `Error` común a propósito para que no salgan al cliente (`plataforma/nucleo/src/errores.ts:1-3`). Corrección a cargo del orquestador: en T1-325 (`:21`), un `Error` común con marca estable exportada (`codigo = "anclas-excedidas"` o `name` propio) y una función que lo reconozca; en T1-326 (`:19-20`), que `leerAnclajes` lo reconozca por esa marca sin depender de `@crm/archivos` ni de `instanceof ErrorDeDominio` (otro código sigue como `almacen`); en esta tarea, la fila de T1-325 del criterio (`:21`) y la nota de T1-325 y T1-326 de arriba. Esta sesión no edita tareas del plan.
- **Segunda revisión de la PR #338:** dos refutadores confirmaron que la contradicción de la nota anterior sigue en pie (severidad media: la PR es solo de plan y T1-325 y T1-326 son humanas y dependen de T1-309, sin integrar). La corrección del texto de T1-325 (`:20`, error del tope), T1-326 (`:20-21`, reconocerlo por su marca, no como `ErrorDeDominio`) y de esta tarea (fila de T1-325 del criterio y la nota de T1-325 y T1-326) queda para la sesión del orquestador, que es la única que edita tareas del plan. No se tomen T1-325 ni T1-326 antes de esa corrección.
