---
id: T1-286
titulo: API: la cola de auditorías fallidas del modo degradado no pierde cambios en silencio (contenido en el log, último intento al cerrar, tope y errores permanentes)
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-278]
requisitos: [REQ-STC-002]
requiere_humano: true
---

## Objetivo

Cumplir las condiciones de la decisión delegada del 2026-12-14 «Cola en memoria de las auditorías fallidas del modo degradado» (`plan/decisiones.md`, «Aceptadas por delegación»; handoff sección a): la cola en memoria se acepta solo si **la pérdida no es silenciosa** (contrato 7.7.2; técnico 9.1.4).

La PR #297 (T1-278) se integró en `desarrollo` (`27985e0`) con el head `c3b077c`, **sin** esas condiciones. En `origin/desarrollo`, `apps/api/src/modoDegradado.ts` (igual que en `c3b077c`): la cola `pendientes` (línea 167) no tiene tope; `auditarPendientes` (197 a 203) reintenta cualquier error, también uno permanente, así que ese cambio bloquea la cola para siempre; el `log.error` del fallo (234 a 237) trae solo `cambiosPendientes: pendientes.length`, sin el contenido del cambio; y nada intenta auditar la cola al cerrar la API: lo pendiente se pierde con el proceso. Las Notas de T1-278 («Límites conocidos»), integradas, dicen además que «la cola crece a lo sumo un elemento por evaluación con cambio», sin tope.

**Punto de partida:** el trabajo hecho en la rama `origin/tarea/T1-278` después de `c3b077c` (`c3b077c..8ca700a`: `cb1bd29` y `8ca700a`), que quedó fuera de la integración. Cumple casi todo: el `log.error` con la cola completa en cada fallo; `ModoDegradado.cerrar()` en el `onClose` antes de `pool.end()`, que loguea la cola al entrar, hace un último intento con tope (`TOPE_DE_CIERRE_MS`) y loguea lo que quede; el reintento en segundo plano con una sola promesa en vuelo (el pedido solo espera la auditoría de un cambio nuevo); los errores permanentes fuera de la cola, logueados completos; tests en `modoDegradado.test.ts` y `arranque.test.ts`; la nota del ADR 0019 §3 y las Notas de T1-278. Le faltan dos cosas que esta tarea suma: (a) al llegar al tope (`TOPE_DE_PENDIENTES`, 100) la rama saca el más viejo en vez de **fusionar los intermedios** (punto 3); (b) la rama clasifica como permanente todo SQLSTATE `22`/`23`, también `23514` (`check_violation`), que acá se trata como **transitorio** (punto 4). Se trae con `git cherry-pick cb1bd29 8ca700a` (o un merge de esos commits) sobre `desarrollo` y se ajusta.

## Criterio de aceptación

Tests con `REQ-STC-002` en el título, contra PostgreSQL real (el fallo de la auditoría se provoca como en `modoDegradado.test.ts` de T1-278):

1. **Contenido en el log:** cada fallo de la auditoría deja un `log.error` con el contenido completo de cada cambio pendiente (`momento`, `evaluadoEn` y `lineasDegradadas` con línea, motivo y detalle), no solo la cantidad.
2. **Último intento al cerrar:** al cerrar la API (el `onClose` de Fastify o el cierre que use la composición) se intenta auditar la cola una vez más; lo que quede sin auditar se loguea completo con `log.error`. Test: con un cambio pendiente y la base de vuelta, el cierre lo audita; con la base caída, el cierre lo loguea completo y termina (no se cuelga ni lanza).
3. **Tope con fusión:** la cola tiene un tope (constante con nombre y su porqué en el comentario). Al llegar a él se conservan el primer y el último cambio pendientes, los intermedios se fusionan y se loguean completos con `log.error`; la cola no crece sin límite. Test: superado el tope, la cola queda en el tope, conserva el primero y el último, y el log trae los fusionados.
4. **Errores permanentes:** un error que no es de conexión (por ejemplo, una violación de restricción o un `22xxx`/`23xxx` de PostgreSQL; la clasificación queda escrita en el código) saca el cambio de la cola y lo loguea completo con `log.error`; los siguientes se siguen auditando. Un error de conexión deja el cambio en la cola, como hoy. **`23514` (`check_violation`) es transitorio:** queda en la cola y se loguea como los demás transitorios (un `check` de la auditoría puede fallar por un desfase de reloj entre la API y la base, que se corrige solo; el comentario de la clasificación lo dice). Test: un `23514` deja el cambio en la cola y el siguiente intento lo audita.
5. **Reintento en segundo plano:** una sola promesa de reintento en vuelo; un pedido de operación solo espera la auditoría de un cambio nuevo, no los reintentos de la cola (como en `cb1bd29`).
6. **ADR 0019 §3:** una nota dice que los cambios posteriores al arranque que no se pudieron auditar esperan en una cola en memoria con las condiciones 1 a 4, y que el registro de respaldo es el log (decisión del 2026-12-14).
7. **Notas de T1-278:** «Límites conocidos» se corrige (la cola tiene tope y fusión; lo que no se audita queda en el log). La tarea está `hecha`: se agrega una nota que cita T1-286, sin reescribir su criterio.
8. Ningún assert existente cambia ni se afloja; los tests de la cola que ya existían solo suman `await modo.esperarAuditoria()` antes de mirar la base, por el punto 5 (el pedido ya no espera el reintento, como en `8ca700a`), y la PR lo explica. `pnpm verificar` pasa.

## Fuentes

- Decisión del 2026-12-14 «Cola en memoria de las auditorías fallidas del modo degradado» (`plan/decisiones.md`; `plan/handoff-cierre.md`, sección a), revisión de la PR #297 por delegación de Lorenzo.
- Contrato 7.7.2; técnico 9.1.4; REQ-STC-002; [ADR 0019](../../docs/adr/0019-modo-degradado-del-stc-en-el-arranque.md), punto 3 de la Decisión.
- `origin/desarrollo` (`27985e0`, la #297 integrada con el head `c3b077c`): `apps/api/src/modoDegradado.ts` (líneas 167, 170 a 180, 197 a 203 y 222 a 239) y las Notas de [T1-278](T1-278-api-el-cambio-del-modo-degradado-que-no-se-pudo-auditar-se-reintenta-hasta-quedar-auditado.md) («Hecho» y «Límites conocidos»).
- `origin/tarea/T1-278`, `c3b077c..8ca700a` (`cb1bd29`, `8ca700a`; fuera de la integración): `apps/api/src/modoDegradado.ts` (`TOPE_DE_PENDIENTES`, línea 143; `esErrorPermanente`, líneas 145 a 154), `modoDegradado.test.ts`, `arranque.ts`, `arranque.test.ts`, la nota del ADR 0019 y las Notas de T1-278.

## Notas

- Creada el 2026-12-14 por [T1-282](T1-282-plan-seguimientos-de-la-revision-de-294-295-y-297.md), a partir de la revisión de la propia T1-282: las filas de la decisión daban la nota del ADR por hecha en la #297, y la rama no la tiene.
- **Humana:** toca la auditoría del STC (contrato 7.7.2). Ninguna tarea automática depende de esta. T1-278 ya está hecha en `desarrollo`, así que la dependencia está cumplida y la tarea se puede tomar.
- **La #297 se integró sin las condiciones** (`27985e0`, head `c3b077c`): los commits `cb1bd29` y `8ca700a` de `tarea/T1-278` quedaron fuera. Mientras esta tarea no se integre, la decisión del 2026-12-14 no está cumplida y `desarrollo` puede perder en silencio un cambio no auditado del modo degradado. Su PR es la #303 (rama `tarea/T1-286`): se integra después de esta PR de plan (#298), tras mezclar `desarrollo` en la rama y pasar T1-286 a `hecha` (`pr.mjs` la bloquea mientras la tarea no exista en `desarrollo`).
- El punto 5 toca `docs/adr/0019`, que documenta `apps/api/src/modoDegradado.ts`; no es otro módulo de código.
