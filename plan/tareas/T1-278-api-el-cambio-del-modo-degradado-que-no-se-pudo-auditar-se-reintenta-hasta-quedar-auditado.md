---
id: T1-278
titulo: API: el cambio del modo degradado del STC que no se pudo auditar se reintenta hasta quedar auditado
etapa: 1
modulo: apps/api
estado: lista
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
