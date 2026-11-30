---
id: T1-107
titulo: Auditoría: los tests de límites prueban que el rechazo ocurre sin tomar la cabeza
etapa: 1
modulo: plataforma/auditoria
estado: hecha
depende: [T0-44]
requisitos: []
requiere_humano: true
---

## Objetivo

Que los tests de `plataforma/auditoria/src/limites.test.ts` prueben de verdad lo que dice la spec de T0-44: el rechazo por profundidad, tamaño o texto que la base no admite ocurre **antes** de `tomar_cabeza()`, así que otra transacción puede auditar mientras tanto.

## Criterio de aceptación

- Un helper corre `auditar(trx, …)` dentro de una transacción que sigue abierta mientras otra auditoría corre (con timeout). Los tests de 700 niveles, de M+1 bytes (con «ñ» y un millón de números), de números con exponente y de U+0000 o surrogates (de la #117) lo usan.
- Prueba de mutación anotada en Notas: si se mueve `acotar()` después de `tomar_cabeza()` en `auditar.ts`, estos tests fallan. Sin la mutación, pasan.
- No se cambia código de producción.

## Fuentes

- T0-44; revisión de la PR #112. El helper `otraAuditaDuranteLaTransaccion` ya está escrito en el commit `e494426` de la rama `tarea/T0-44` (en GitHub), y se puede traer de ahí.

## Notas

- Creada por T1-104 (2026-11-30). La segunda pasada de T0-44 llegó cuando la #112 ya estaba integrada y la #117 había cubierto el resto.
- `requiere_humano: true` (revisión de la PR #126): toda tarea de `plataforma/auditoria` la aprueba una persona (T0-30, instrucción 8; `pr.mjs` la retiene igual).
- Plan (T1-107, 2026-11-30): traer `otraAuditaDuranteLaTransaccion` de `e494426` a `limites.test.ts` (corre `intento(trx)` en `enTransaccion(base.db, …)` y, con esa transacción todavía abierta, lanza otra `auditar(base.db, …)` con 2 s de timeout) y pasarle los cuatro tests: 700 niveles, M+1 bytes (con «ñ» y el millón de números), mil números con exponente (1e300 y 1e-300) y U+0000 o surrogates. Cada uno llama a `auditar(trx, …)` en vez de `auditar(base.db, …)`. `enTransaccion` reutiliza la transacción que recibe (sin savepoint), así que una cabeza tomada dentro de `auditar(trx, …)` queda tomada hasta el fin de la transacción del helper. `otraAuditaMientras` queda para el test del INSERT directo, que usa el cliente de pg.
- Hecho: solo cambia `plataforma/auditoria/src/limites.test.ts`. Sin cambios en código de producción ni en requisitos (`requisitos: []`; los tests siguen nombrando REQ-PLA-003, que ya estaba hecho).
- Prueba de mutación: se movieron las dos llamadas a `acotar()` de `auditar.ts` a después de `tomar_cabeza()` (dentro de `enTransaccion`).
  - Con los tests de antes (en `desarrollo`): los cuatro seguían en verde; solo fallaba «con la cabeza tomada por otra transacción…». Es lo que señaló la revisión de la #112: el rechazo revertía la transacción de `auditar(base.db, …)` y soltaba la cabeza antes de que arrancara la otra.
  - Con los tests nuevos: fallan los cuatro con «la otra transacción quedó esperando la cabeza» (más el de la cabeza tomada): 5 fallidos, 6 en verde.
  - Sin la mutación (`git checkout` de `auditar.ts`): 11/11 en verde.
