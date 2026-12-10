---
id: T1-255
titulo: Plan: seguimientos de T1-212 y T1-210
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Cargar al plan los seguimientos que pidió la sesión de revisión del 2026-12-09, por delegación de Lorenzo, al dar «Lista» a la PR #253 (T1-212, `plataforma/auditoria`, `verificarParaTerceros`) y a la PR #254 (T1-210, `modulos/red-ferroviaria`, conformidades de las correcciones del informe inicial). No toca código.

## Criterio de aceptación

- T1-256 (`plataforma/auditoria`, humana, depende de T1-212): un test que prueba el `pg_advisory_xact_lock` del tope por actor sin la cola en memoria (dos copias del caso de uso con su pool sobre la misma base) y falla si se quita el candado; el test del pool sin el reloj de 50 ms; el 403 por rol decidido antes que la validación del cuerpo y auditado; el motivo genérico desde un código y no desde un regex; los bordes de `cadena-recortada` con `ultima + 1`; y la corrección de la nota de T1-212 que da por probado el candado.
- T1-257 (`apps/api`, humana, depende de T1-212): monta la ruta de `verificarParaTerceros` con `statement_timeout` en los recorridos de la cadena y su test. No había ninguna tarea que montara la ruta.
- T1-258 (`modulos/red-ferroviaria`, humana, depende de T1-210): `pg_try_advisory_lock` y 409 `carga-en-curso` en lugar de esperar el candado con la conexión tomada; índices `discrepancias/<i>` en las posiciones del pedido; el intento rechazado auditado fuera de la transacción del llamador y sin `catch` mudo; y la corrección de la nota de la línea 49 de T1-210.
- T1-259 (`apps/api`, humana, depende de T1-210): `registro.ts` pasa el almacén al plugin de red ferroviaria, con test de composición. T1-136 cubre bienes y sucesos, no red.
- `plan/decisiones.md`: fila del 2026-12-09 «Límite global de turnos de verificarParaTerceros» en «Pendientes de revisar».
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisiones del 2026-12-09 de las PR #253 (T1-212) y #254 (T1-210); regla de delegación de Lorenzo (`plan/decisiones.md`).
- Verificado contra `origin/tarea/T1-212` (`a6277eb`): `plataforma/auditoria/src/terceros.ts`, `src/terceros.test.ts` y la tarea T1-212; contra `origin/tarea/T1-210` (`1a0c7ed`): `modulos/red-ferroviaria/src/aplicacion/conformidades.ts`, `conformidades.test.ts`, `src/dominio/inventarioDeInicio.ts`, `src/http/index.ts`, `plan/decisiones.md` y la tarea T1-210; contra `origin/desarrollo` (`0348382`): `plataforma/auditoria/src/cadena.ts`, `plataforma/db/src/pool.ts`, `apps/api/src/registro.ts`, `src/composicion.ts` y las tareas T1-136, T1-60 y T1-99.

## Notas

- Creada el 2026-12-09; `hecha` al integrarse. Ids T1-251 a T1-254 reservados por la PR #256 (sin integrar): no se usan.
- Ya cubierto, sin duplicar:
  - **Ruta de `verificarParaTerceros`:** ninguna tarea de `plan/tareas/` la montaba (búsqueda por `terceros`, `verificarParaTerceros`, `cnrt`, `auditoría` y `ruta`); solo las Notas de T1-212 la dejaban para otra tarea. De ahí T1-257, con el `statement_timeout`.
  - **Almacén para red ferroviaria:** T1-136 pasa el almacén a bienes y a sucesos; no a red. De ahí T1-259, en lugar de sumarle el criterio a T1-136, que depende de T1-129 y T1-135 y no de T1-210.
- Las dos notas a corregir (T1-212, línea 54; T1-210, línea 49) están en ramas sin integrar: se corrigen como criterio de T1-256 y T1-258, en el archivo de la tarea cuando ya esté en `desarrollo`.
- Las cuatro tareas nuevas son humanas: dependen de T1-212 o T1-210, que lo son (ADR 0012 §1; T0-30). T1-259 no toca credenciales del almacén, pero cambia qué módulos escriben en COMPLIANCE, como T1-136.
- No toca código, archivos de control ni `docs/fuentes/`.
