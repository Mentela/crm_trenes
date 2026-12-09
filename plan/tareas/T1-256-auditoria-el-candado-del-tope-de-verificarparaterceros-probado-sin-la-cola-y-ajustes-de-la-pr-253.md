---
id: T1-256
titulo: Auditoría: el candado del tope de verificarParaTerceros probado sin la cola y ajustes de la revisión de la PR 253
etapa: 1
modulo: plataforma/auditoria
estado: lista
depende: [T1-212]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Seguimientos de la revisión de la PR #253 (T1-212, `origin/tarea/T1-212`, `a6277eb`), sesión del 2026-12-09, que dio la PR por «Lista» y pidió estos ajustes por delegación de Lorenzo (`plan/decisiones.md`).

En `plataforma/auditoria/src/terceros.ts`, `verificarParaTerceros` (líneas 132 a 193) pone cada pedido en `enColaDelUsuario` (línea 198, una cola en memoria por usuario) y en `conTurno` (línea 217) antes de abrir la transacción que toma `pg_advisory_xact_lock` (línea 159), cuenta y audita. Como la cola ya serializa los pedidos del mismo usuario en un proceso, el test «con pedidos en paralelo del mismo actor no se pasa el tope» (`src/terceros.test.ts`, línea 380) sigue en verde aunque se quite el candado: ningún test ejercita el candado, que es lo único que ordena pedidos del mismo usuario que llegan a dos procesos de la API (hallazgo medio). Además, cuatro hallazgos bajos.

## Criterio de aceptación

- **El candado del tope, probado sin la cola (medio).** Test nuevo en `src/terceros.test.ts`, con REQ-PLA-003 en el título, contra PostgreSQL como `crm_app`: dos copias independientes de `verificarParaTerceros`, cada una con su propia cola y sus propios turnos (por ejemplo, dos importaciones del módulo con `vi.resetModules()` e `import("./terceros.ts")`, o dos procesos hijos), cada una con su propio pool sobre la misma base, piden en paralelo para el mismo usuario `cnrt` que ya tiene `TOPE_DE_VERIFICACION_PARA_TERCEROS.llamadas - 1` llamadas en la ventana. Para que la carrera se dé siempre, la cadena es larga y el recorrido usa `{ lote: 1 }`, así los dos cuentan antes de que ninguno audite. Con el candado, uno da 200 y el otro 429, y los registros `verificar-cadena` y `verificar-cadena-rechazada` del actor en la ventana no pasan del tope. El test falla si se quita la línea del `pg_advisory_xact_lock` (`terceros.ts`, línea 159): se comprueba a mano y se deja la salida en las Notas de esta tarea.
- **El test del pool sin reloj (bajo).** «pedidos en paralelo no toman todo el pool mientras dura un recorrido» (`src/terceros.test.ts`, línea 399) deja de esperar `setTimeout(…, 50)` (línea 425): espera una condición observable, por ejemplo que `pg_locks` (candados `advisory`) o `pg_stat_activity` muestren las `VERIFICACIONES_SIMULTANEAS_PARA_TERCEROS` transacciones abiertas, y recién ahí corre la consulta ajena. Las expectativas del test no se aflojan.
- **El 403 por rol antes que la validación del cuerpo (bajo).** Hoy `validar(pedido)` (línea 138) corre antes que la cola y la transacción, así que un usuario sin el rol `cnrt` con un cuerpo inválido recibe 422 `verificacion-invalida` sin que el rechazo quede auditado ni cuente para el tope. El orden pasa a depender del rol, que se conoce sin ir a la base (`usuario.roles`):
  - **Con el rol `cnrt`:** `validar(pedido)` sigue corriendo antes de la cola, del turno y de la transacción, como hoy. Un cuerpo inválido da 422 `verificacion-invalida` sin ninguna sentencia en la base (ni `begin`, ni el `pg_advisory_xact_lock`, ni la cuenta), sin auditar y sin contar para el tope, también cuando el usuario ya está en el tope: con el rol, el cuerpo inválido da 422 y no 429. Así el test de la línea 176 (`usuario()` tiene el rol; `expect(sentencias).toEqual([])` en la línea 194, que captura toda sentencia del pool) sigue igual, sin tocarlo.
  - **Sin el rol:** no se valida el cuerpo. Se entra en la cola, el turno y la transacción con el candado, como ahora: si está en el tope, 429 (con el registro de `verificar-cadena-limitada` la primera vez, como hoy); si no, 403 auditado (`verificar-cadena-rechazada`) que cuenta para el tope, cualquiera sea el cuerpo.
  - Tests con REQ-PLA-003 en el título: un usuario sin el rol con `{ huella: "…" }` recibe 403 y hay un registro nuevo del rechazo (leído con otra conexión); un usuario con el rol que ya tiene `TOPE_DE_VERIFICACION_PARA_TERCEROS.llamadas` llamadas en la ventana y manda un cuerpo inválido recibe 422 `verificacion-invalida` sin sentencias y sin registro nuevo. La regla (el cuerpo solo se valida con el rol, y antes de la base) queda en `SPEC.md` y en el comentario de `verificarParaTerceros`.
- **El motivo genérico sale de un código (bajo).** `motivoGenerico` (líneas 247 a 251) deja de clasificar con `/repetido|falta el registro/` sobre el texto de `problemaDe` (`src/cadena.ts`, líneas 62 a 73). `problemaDe` (o una función nueva de `cadena.ts`, sin cambiar lo que devuelven `verificarCadena` y `comprobarRegistro`) da un código de un vocabulario cerrado (repetido, faltante, enlace, tiempo que retrocede, contenido alterado) y `motivoGenerico` lo mapea con un `switch` exhaustivo que TypeScript controla (`never`). El retroceso de `registrado_en` (línea 69 de `cadena.ts`), que hoy cae en `enlace-roto` por descarte, se mapea a propósito y queda dicho en `SPEC.md`. Test por cada código: el motivo genérico esperado.
- **El borde de `cadena-recortada` (bajo).** En `recorrer` (línea 302), `rota(ultima + 1, "cadena-recortada")` con `ultimaAnclada > ultima` y `hasta >= ultima`. Tests de los bordes: anclaje publicado en `ultima` (íntegra), en `ultima + 1` (rota en `ultima + 1`), cadena vacía (`ultima` 0) con un anclaje en 1, y `hasta` anterior al final con un anclaje posterior (íntegra en el tramo pedido). La tarea revisa si informar `ultima + 1` contradice que `no-existe` no dice dónde termina la cadena (test de la línea 146) y deja escrita la decisión en `SPEC.md`; si cambia la respuesta, el test de la línea 151 se ajusta sin aflojar (mismo estado y motivo exactos).
- **La nota de T1-212 que da por probado el candado.** En las Notas de T1-212 (`plan/tareas/T1-212-…`, línea 54 en `origin/tarea/T1-212`), «Se comprobó además que el test de pedidos en paralelo falla si se quita el candado» dejó de ser cierto desde la cola por usuario (nota de la línea 55, revisión de la PR #253). Se corrige ahí, en el archivo de T1-212 de `desarrollo` si ya está integrada, remitiendo a esta tarea.
- Ningún test existente se afloja. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #253 (T1-212), sesión del 2026-12-09: un hallazgo medio y cuatro bajos.
- REQ-PLA-003; técnico 9.1.4, 9.2.5 y 10.2; contrato 24.3.3.
- Verificado contra `origin/tarea/T1-212` (`a6277eb`): `plataforma/auditoria/src/terceros.ts` (`verificarParaTerceros`, líneas 132 a 193; candado, línea 159; `enColaDelUsuario`, línea 198; `conTurno`, línea 217; `motivoGenerico`, líneas 247 a 251; `recorrer`, líneas 259 a 305), `src/terceros.test.ts` (líneas 146, 151, 176, 380, 399 y 425) y la tarea T1-212 (Notas, líneas 54 y 55); contra `origin/desarrollo` (`0348382`): `plataforma/auditoria/src/cadena.ts` (`problemaDe`, líneas 62 a 73).

## Notas

- Creada por T1-255 (2026-12-09). Humana, como T1-212: `plataforma/auditoria` siempre lo es. Depende de T1-212 (PR #253, sin integrar).
- El límite global de turnos con varias réplicas de la API y el `statement_timeout` de los recorridos quedan para T1-257 (la ruta) y para la fila «Límite global de turnos de verificarParaTerceros» de `plan/decisiones.md`, «Pendientes de revisar».
