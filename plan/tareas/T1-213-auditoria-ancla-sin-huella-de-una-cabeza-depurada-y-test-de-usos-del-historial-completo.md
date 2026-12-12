---
id: T1-213
titulo: Auditoría: el ancla no publica la huella de una cabeza depurada y el test de usos del historial cubre lo que falta
etapa: 1
modulo: plataforma/auditoria
estado: hecha
depende: [T1-187]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Seguimientos bajos de la revisión de la PR #214 (T1-187), sesión del 2026-12-02:

- **`anclarCabeza` publica la huella de una cabeza depurada.** `historialDelModulo` (T1-187, integrada en `202c5ab`) no devuelve ninguna huella, ni `huella` ni `huellaAnterior`, de ningún registro: con SHA-256 sin sal, el resto del contenido a la vista y cada huella encadenada a la anterior, la de cualquier registro posterior a uno depurado (un pedido de otra autoridad, sin `motivo` ni `solicitante`) confirma un motivo previsible por fuerza bruta (`plan/decisiones.md`, «Aceptadas por delegación», fila «El historial no devuelve ninguna huella», que reemplaza a la de «Huella de un registro depurado en el historial»). Así, las únicas huellas que salen del sistema son las anclas: `anclarCabeza` (`plataforma/auditoria/src/verificar.ts`) publica `{ secuencia, huella }` de la cabeza de la cadena tal cual. Si la cabeza es un registro que el historial depura, o es posterior a uno depurado y quien recibe el ancla tiene, por otra ancla anterior y por el historial, todo lo que hay entre medio, el ancla publicada (a la CNRT, por ejemplo) sirve para lo mismo que la huella que el historial ya no entrega.
- **El test de usos de `historialDelModulo` tiene huecos.** `historial-usos.test.ts` (rama de T1-187) recorre `modulos/*/src` con el AST de TypeScript y exige el literal del propio módulo, pero no cubre un nombre armado en tiempo de ejecución, un `export *` que reexporte `historialDelModulo`, un acceso por `Object.values` (o por índice) sobre el espacio de nombres de `@crm/auditoria`, ni `apps/`.

## Criterio de aceptación

- `anclarCabeza` no publica la huella de un registro que `historialDelModulo` depuraría para alguna autoridad, y la tarea evalúa y documenta en `SPEC.md` el caso de dos anclas con un registro depurado entre medio (si el que recibe las anclas puede ver por el historial todos los registros intermedios, con su contenido salvo lo depurado). No supone que el historial entregue huellas: no las entrega. La tarea elige cómo (por ejemplo, anclar el último registro que no se depura, o publicar el ancla solo hacia quien puede ver ese contenido) y lo documenta en `SPEC.md` con la cita (Ley 25.326, art. 4 y 5; técnico 9.1.4). La verificación con anclajes (`verificarCadena`, `comprobarRegistro`) sigue funcionando con el ancla nueva. Si la solución cambia qué se publica o cómo lo verifica la CNRT (por ejemplo, sal o HMAC en la huella), es una decisión de arquitectura: ADR `Propuesta` y la tarea pasa a `bloqueada`.
- `historial-usos.test.ts` también falla ante: un `historialDelModulo(nombre)` con un argumento que no es un literal (variable, plantilla con sustituciones, concatenación); un `export *` de `@crm/auditoria` desde un módulo; un acceso por `Object.values`, `Object.entries` o índice a un espacio de nombres importado de `@crm/auditoria`; y un uso desde `apps/` (que no tiene módulo propio: ahí no se admite ninguno, salvo que la tarea documente un caso legítimo). Cada caso con su ejemplo en el test, como los que ya tiene.
- Tests con REQ-PLA-003 en el título: cabeza depurada, el ancla no publica su huella; cabeza no depurada, igual que hoy. Ningún test existente se afloja.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #214 (T1-187), sesión del 2026-12-02: dos seguimientos bajos.
- REQ-PLA-003; técnico 9.1.4 y 9.2.5; Ley 25.326, art. 4 y 5; CLAUDE.md (un módulo no lee datos de otro).
- Verificado contra `origin/desarrollo` (`91b15b7`): `plataforma/auditoria/src/verificar.ts` (`anclarCabeza`). En `origin/tarea/T1-187` (`ba10156`): `src/historial.ts` (`historialDelModulo`, `depurado`) y `src/historial-usos.test.ts` (recorre solo `modulos/*/src`). Revisado por T1-219 en `f24d31d` (T1-187 integrada): `historial.ts` (cabecera, «Ninguna huella sale») y `SPEC.md` («Sin huellas»).

## Notas

- Creada por T1-209 (2026-12-02). Humana: `plataforma/auditoria` siempre lo es, y depende de T1-187 (humana, PR #214 abierta), que trae el historial y el test de usos.
- Ajustada por T1-219 (2026-12-02): la PR #214 se integró con la decisión de no devolver ninguna huella en el historial (`9e6421a`, integrada en `202c5ab`); el objetivo y el criterio ya no suponen que el historial entregue huellas, y suman el caso de dos anclas con un depurado entre medio. `anclarCabeza` sigue siendo de esta tarea.
- Va aparte de T1-212 porque esa no necesita el historial depurado; las dos tocan `SPEC.md`: la segunda se rebasa sobre la primera.
- Plan e implementación (2026-12-10, agente autónomo):
  1. `anclarCabeza` publica el último registro que `historialDelModulo` no depura para ninguna autoridad (`seDepuraParaAlgunaAutoridad()` en `historial.ts`, la misma regla que `depurar()`): la cabeza si no se depura, si no el anterior que no se depura, o el génesis. Se elige en el mismo recorrido y la misma foto (REPEATABLE READ) que verifica la cadena (`recorrerEnFoto` en `verificar.ts`). El ancla sigue siendo `{ secuencia, huella }` de un registro de la cadena: no cambia qué se publica ni cómo verifica la CNRT, así que no hace falta ADR. Tests en `src/ancla.test.ts` (REQ-PLA-003): cabeza no depurada igual que hoy, cabeza depurada (en `antes` o `despues`, una o varias, todas: génesis), `autoridad` sin motivo o no texto, y verificación y detección de reescritura con el ancla nueva (`verificarCadena`, `comprobarRegistro`).
  2. Caso de dos anclas con un depurado entre medio: evaluado y documentado en `SPEC.md` («Qué se ancla»). Queda expuesto solo si quien recibe las anclas ve por el historial todos los registros intermedios (tramo sin otra actividad, p. ej. de génesis al primer ancla). Cerrarlo del todo requiere sal/HMAC o un secreto en la cadena: decisión de arquitectura no tomada; **seguimiento: proponer un ADR** en otra tarea.
  3. `historial-usos.test.ts` ahora también falla ante nombres no literales (concatenación, `String.raw`, spread, paréntesis), `export *` / `export * as` de `@crm/auditoria`, usos del espacio de nombres (`import * as`, `await import`, `require`) que no sean `a.<nombre>` (`Object.values`, `Object.entries`, índice, spread, pasarlo como valor, desestructuración computada o con resto) y cualquier uso en `apps/` (sin módulo propio; se ignoran `node_modules` y salidas de build). Ningún test existente se tocó salvo agregar casos.
