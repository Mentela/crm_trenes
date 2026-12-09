---
id: T1-224
titulo: Plan: ajustes de T1-212 y T1-206 y existe con versión vacía en archivos
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar al plan los cambios pedidos por la sesión de revisión del 2026-12-02, decididos por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación»): un ajuste de la especificación de T1-212 por la revisión de la PR #233 (T1-219), y un ajuste de T1-206 y una tarea nueva de `plataforma/archivos` por la revisión de la PR #230 (T1-205, integrada). No toca código.

## Criterio de aceptación

- T1-212 (`plataforma/auditoria`): el rechazo 403 por falta del rol `cnrt` se audita en su propia transacción (si no, el rollback de la del pedido lo borra), con un test que lo comprueba; los rechazos cuentan para el tope de llamadas (429), que se controla antes que el rol. Estado, `depende` y `requiere_humano` sin cambios.
- T1-206 (`modulos/bienes`): cuando `Almacen.consultar` devuelve una huella, la conciliación lee el objeto (`leer`, que recalcula el SHA-256) y lo compara con la intención antes de dar la foto por guardada; si no coincide, `fallida`. Una marca de borrado (`consultar` da `null`) la deja `fallida`. Tests de los dos casos. Estado, `depende` y `requiere_humano` sin cambios.
- T1-225 (`plataforma/archivos`, humana, depende de T1-205): `cabeceraDelObjeto` usa `version !== undefined`, y una versión vacía se rechaza con un 400 antes de llamar a S3 (opción conservadora), en `existe` y en las demás operaciones que reciben versión; test de `existe` con versión vacía.
- `plan/decisiones.md`: tres filas del 2026-12-02 en «Aceptadas por delegación».
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisiones del 2026-12-02 de las PR #233 (T1-219) y #230 (T1-205); regla de delegación de Lorenzo (`plan/decisiones.md`).
- Verificado contra `origin/desarrollo` (`8913201`, con las PR #230 y #233 integradas): `plataforma/archivos/src/s3.ts` (`cabeceraDelObjeto`, línea 36: `...(version ? { VersionId: version } : {})`), `src/exportaciones.ts` (`existe`, líneas 240 a 243, y su JSDoc, líneas 54 a 60), `src/almacen.ts` (`leer`, líneas 146 a 159; `consultar`, líneas 168 a 183; `huella-no-coincide`, línea 77); `plataforma/auditoria/src/auditar.ts` (`auditar` con `enTransaccion`) y `plataforma/db/src/pool.ts` (`enTransaccion` reusa una `Transaction`); `modulos/exportacion/db/migraciones/0002-pedidos.sql` (línea 51) y `src/aplicacion/descarga.ts` (línea 129); Notas de T1-205 («Lo hecho» y «Límites conocidos»).

## Notas

- Creada el 2026-12-02; `hecha` al integrarse.
- **Cita de T1-212 corregida:** el pedido ubicaba lo que se cambia en las líneas 47 a 49 y 54 del archivo de T1-212, pero en `origin/desarrollo` (`8913201`) ese archivo tiene 43 líneas. Lo que se ajustó está en el criterio de aceptación: el rechazo auditado (línea 23), la auditoría en la misma transacción (línea 25), el tope de llamadas (línea 26) y los tests (línea 29), más una nota nueva.
- Ya cubierto, sin duplicar:
  - **A:** nada en `plan/tareas/` ni en `plan/decisiones.md` cubría auditar el rechazo fuera de la transacción del pedido ni contar los rechazos para el tope (T1-212 decía «en la misma transacción» y contaba «las consultas auditadas»). Se ajusta T1-212; no hay tarea nueva.
  - **B 1:** ninguna tarea trata la versión vacía (búsqueda de `version`, `VersionId` y «versión vacía» en `plan/tareas/` y `plan/decisiones.md`); de ahí T1-225.
  - **B 2:** la marca de borrado ya estaba cubierta en parte: T1-206 dejaba `fallida` toda foto con `consultar` en `null`, y las Notas de T1-205 («Límites conocidos») explican que una marca de borrado da `null`. Se hace explícita en T1-206, con su test. El recálculo de la huella no estaba: T1-206 comparaba la huella del metadato, y T1-205 dejó dicho que `consultar` no la recalcula. T1-217 (PDF huérfanos del acta, `modulos/bienes`) sigue «el patrón de T1-206»: si también asienta por el metadato, es un seguimiento de esa tarea, que esta PR no cambia (no lo pidió la revisión).
- T1-225 es humana como las demás de `plataforma/archivos` (T1-164, T1-195 y T1-205). Ninguna automática depende de ella.
- No toca código, archivos de control ni `docs/fuentes/`.
