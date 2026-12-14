---
id: T1-278
titulo: API: el cambio del modo degradado del STC que no se pudo auditar se reintenta hasta quedar auditado
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-84]
requisitos: [REQ-STC-002]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #269 (T1-84), pedido por la sesión de revisión al revisar la PR #280 (T1-276): es auditoría con efecto legal (contrato 7.7.2; técnico 9.1.4), así que va a tarea y no a deuda.

En `origin/tarea/T1-84` (`e33c316`), `apps/api/src/modoDegradado.ts`, `reevaluar` (líneas 181 a 201): la línea 187 decide si hubo cambio comparando con `lineas`, la 188 guarda el resultado nuevo en `lineas` antes de auditar y las líneas 191 a 198 auditan con `registrar`. Si la auditoría de un cambio falla (no la del arranque, que en la línea 196 vuelve a lanzar y tumba el arranque), la línea 197 solo lo loguea. La evaluación siguiente compara contra `lineas`, que ya tiene el estado nuevo: no ve cambio y no lo vuelve a auditar. Ese cambio del modo degradado (una línea que pasa a degradada o vuelve a operar) queda sin registro inviolable.

## Criterio de aceptación

- Un cambio del modo degradado cuya auditoría falla queda pendiente y se vuelve a auditar en las evaluaciones siguientes (al llegar un pedido de operación o al minuto, `REEVALUAR_MS`) hasta que la auditoría sale bien; o, como alternativa que la tarea elige y documenta, el estado nuevo no se adopta hasta auditarse. En los dos casos el registro dice el momento en que se evaluó (`evaluadoEn`) y no se pierde ningún cambio intermedio: si mientras tanto hubo otro cambio, se auditan los dos, en orden, o se documenta por qué alcanza con el último.
- El arranque sigue igual: si falla la auditoría del arranque, no arranca (línea 196).
- La respuesta a los pedidos no espera a la auditoría pendiente más que hoy; el log de error de la línea 197 se mantiene.
- Tests con REQ-STC-002 en el título, en `apps/api`: falla la auditoría de un cambio, la evaluación siguiente lo vuelve a auditar y queda un solo registro del cambio; si la auditoría sigue fallando, sigue pendiente. Ningún test existente se afloja.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #269 (T1-84), 2026-12-10; pedido de la sesión de revisión sobre la PR #280 (T1-276).
- Contrato 7.7.2; técnico 9.1.4 (registro inviolable); REQ-STC-002; ADR 0019 (`docs/adr/0019-modo-degradado-del-stc-en-el-arranque.md`, en la rama de T1-84), decisión 3: «Cada cambio posterior del conjunto se audita igual con `momento: "cambio"`».
- Verificado contra `origin/tarea/T1-84` (`e33c316`): `apps/api/src/modoDegradado.ts`, líneas 160 a 201 (`registrar` y `reevaluar`) y 216 a 223 (`vigentes`).

## Notas

- Creada por T1-276 (2026-12-10).
- **Humana:** depende de T1-84, que es humana y no está integrada (PR #269). Por la instrucción 9 de T0-30 («las tareas `requiere_humano` son hojas: ninguna tarea automática depende de ellas»), una tarea automática no puede depender de ella. Además toca auditoría con efecto legal (contrato 7.7.2).
- Si la PR #269 se integra con otro arreglo para esto, la tarea revisa el código integrado y cita las líneas nuevas.
- Va aparte de la fila de deuda de `enCurso ??=` (sección e del handoff, misma PR): esa se corrige sola en el pedido siguiente o al minuto y no pierde registros.
- **Plan (2026-12-14):** T1-84 ya está integrada (PR #269, `2c3920e`) con el mismo código que cita el objetivo; se arregla sobre `apps/api/src/modoDegradado.ts` de `desarrollo`. 1) Tests REQ-STC-002 en `apps/api/src/modoDegradado.test.ts` con la auditoría fallando de verdad en la base (sesión de una sola conexión como crm_app puesta en `default_transaction_read_only`, sin dobles). 2) Cola de cambios pendientes en `crearModoDegradado`. 3) `pnpm verificar`.
- **Hecho (2026-12-14):** se eligió la primera alternativa del criterio: el estado nuevo rige ya (la línea se corta o vuelve a operar sin esperar a la auditoría, como hasta ahora) y el cambio queda en una cola en memoria (`pendientes`), en el orden en que se evaluó. Cada evaluación siguiente (pedido de operación con la evaluación vencida: al minuto, al cambiar el día o al invalidar) audita la cola en orden y se detiene en el primero que falla; el log de error se mantiene (ahora con `cambiosPendientes`). Se auditan todos los cambios intermedios, no solo el último: cada uno marca un período en que una línea operó o no, que es lo que el registro inviolable tiene que mostrar (técnico 9.1.4). `evaluadoEn` es el momento de la evaluación, no el del intento de auditoría (antes se tomaba al auditar). El arranque no cambia: no pasa por la cola y, si su auditoría falla, `iniciar` lanza y la API no arranca.
- **Espera de los pedidos:** con cambios pendientes, la evaluación del minuto hace un intento de auditoría que el pedido espera (como hoy espera la del cambio y la propia evaluación, que también va a la base); con la base caída, el intento falla al primer registro y no se repite hasta la evaluación siguiente. Los pedidos concurrentes comparten la misma evaluación (`enCurso`).
- **Límites conocidos (no los pide el criterio):** la cola vive en memoria de la instancia: si el proceso se reinicia con cambios pendientes, esos se pierden, pero el arranque audita el estado vigente (o no arranca). Sin pedidos de operación no hay reevaluación y por lo tanto tampoco reintento. Si `auditar` confirmara el registro y fallara después del commit (se corta la conexión al responder), el reintento podría duplicarlo; un duplicado no pierde información. La cola crece a lo sumo un elemento por evaluación con cambio (una por minuto).
- **Revisión:** en esta sesión no había herramienta de subagentes; la revisión de `revision/SKILL.md` (rol `revisor-codigo`; el diff no toca auth, endpoints ni SQL nuevo, así que no corresponde `revisor-seguridad` ni `revisor-ui`) la hizo el propio agente sobre el diff. Sin problemas críticos ni altos; se simplificó la condición de `cambio`, que ya no necesita el caso del arranque.
- **Revisión de la PR #297 (2026-12-14, decisión delegada: se acepta la cola en memoria, pero la pérdida no puede ser silenciosa; contrato 7.7.2, técnico 9.1.4).** Hecho en `apps/api`: (a) cada fallo transitorio loguea con `log.error` la cola completa (`pendientes`: momento, líneas con motivo y detalle, `evaluadoEn`), además de `cambiosPendientes`; (b) `ModoDegradado.cerrar()` en el `onClose` de `arranque.ts` (ahí está el `pool.end()`, no en `app.ts`), antes de cerrar la base: espera el reintento en vuelo, hace un último intento y, si falla, loguea la cola completa; (c) tope de 100 (`TOPE_DE_PENDIENTES`, configurable con `topeDePendientes`): al llenarse, el cambio más viejo sale de la cola después de quedar completo en el log (`cambioNoAuditado`); no se fusionan cambios porque cada uno es un período distinto en que una línea operó o no; los errores permanentes (`esErrorPermanente`: `ErrorDeDominio` de `acotar()` y SQLSTATE de clase 22/23) sacan ese cambio de la cola, completo al log, y se sigue con el próximo; (d) el reintento va en segundo plano con una sola promesa en vuelo (`auditando`); el pedido solo espera la auditoría cuando su evaluación trae un cambio nuevo; (e) tests REQ-STC-002 de (a), (b), (c), los errores permanentes, la clasificación de SQLSTATE y el segundo plano; (f) nota en ADR 0019 §3: el registro de respaldo es el log (el estado del ADR no cambia).
  - Los dos tests existentes de la cola ahora llaman a `modo.esperarAuditoria()` antes de mirar la base cuando no hay cambio nuevo: por (d) el reintento ya no lo espera el pedido. No se cambió ningún assert.
  - El test del error permanente usa un detalle con U+0000, que `acotar()` rechaza (`auditoria-fuera-de-limite`) antes de llegar a la base; la rama de SQLSTATE 22/23 se cubre con el test de la clasificación.
- REQ-STC-002 sigue `en-curso`: esta tarea cubre solo la auditoría de los cambios del modo degradado, no el resto de su criterio.
