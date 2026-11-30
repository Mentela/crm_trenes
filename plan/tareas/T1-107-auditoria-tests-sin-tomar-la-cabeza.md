---
id: T1-107
titulo: Auditoría: los tests de límites prueban que el rechazo ocurre sin tomar la cabeza
etapa: 1
modulo: plataforma/auditoria
estado: lista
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
