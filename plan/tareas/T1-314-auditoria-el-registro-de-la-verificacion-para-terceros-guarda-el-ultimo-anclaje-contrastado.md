---
id: T1-314
titulo: Auditoría: el registro de la verificación para terceros guarda la secuencia del último anclaje contrastado (si lo decide una persona)
etapa: 1
modulo: plataforma/auditoria
estado: bloqueada
depende: [T1-291]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión independiente de la PR #320 (T1-291, `origin/tarea/T1-291`, `276ad33`), 2026-12-15, hallazgo bajo que **decide una persona**. T1-291 suma `ultimoAnclajeContrastado` a la respuesta de `verificarParaTerceros` (`plataforma/auditoria/src/terceros.ts`), pero por su criterio («lo que se audita no cambia») el registro `verificar-cadena` guarda el resultado sin esa secuencia: `comoSeAudita` lo arma campo por campo con `{ estado, hasta, primerError? }`. Así, la cadena de auditoría no permite reconstruir **contra qué anclaje se contrastó la respuesta que recibió la CNRT**: después solo se puede aproximar con los anclajes publicados, y no con certeza (la lectura del proveedor perezoso pudo venir de la caché y el corte depende de `hasta` y del primer error).

**Bloqueada hasta la decisión.** La fila «Secuencia del último anclaje contrastado fuera del registro de la verificación para terceros» de `plan/decisiones.md` («Pendientes de revisar») y de la sección a de `plan/handoff-cierre.md` dice qué se eligió mientras tanto. Si la persona decide auditarla, la tarea pasa a `lista` con este criterio; si decide que no, se cierra como `hecha` sin cambios de código, con la decisión en las Notas.

## Criterio de aceptación

Solo si la decisión es auditar la secuencia:

- `comoSeAudita` suma `ultimoAnclajeContrastado` en `integra` y en `rota` (el mismo valor que la respuesta, `null` incluido), sigue armando el resultado campo por campo y nunca guarda la huella del anclaje ni la de un registro (técnico 10.2: solo el estado; ADR 0021, «Límites»). `no-existe` no la lleva, como en la respuesta.
- Tests con `REQ-PLA-003` en el título, contra PostgreSQL real: con anclajes en las secuencias 2 y 4 y una cadena que llega al menos a 4, con `hasta` 4 el registro `verificar-cadena` guarda `ultimoAnclajeContrastado: 4`, con `hasta` 3 guarda 2, con un anclaje distinto el `rota` guarda la secuencia del anclaje que no coincidió y sin anclajes dentro de `hasta` guarda `null`; en todos, el registro sigue la cadena (`verificarCadena` íntegra) y el valor auditado es igual al de la respuesta.
- **Asserts existentes que cambian (por eso la tarea es humana):** los de `terceros.test.ts` que hoy fijan el resultado auditado sin la secuencia, con el comentario «Lo que se audita no cambia (T1-291)», en «REQ-PLA-003: la llamada aceptada queda auditada con quién, la autoridad, hasta qué secuencia y el resultado» y en «REQ-PLA-003: el plazo que vence después del lote N corta tras exactamente N lotes; sin vencer, el mismo pedido termina». Cambia el valor esperado del `resultado` auditado (suma la secuencia), no se aflojan: siguen con `toEqual` exacto; los títulos no cambian. La PR lista cada assert cambiado y el motivo (la decisión).
- `plataforma/auditoria/SPEC.md` deja de decir «Lo que se audita no cambia» y dice qué se audita y por qué (la decisión, con su fecha). El orden de los rechazos (403, 422, 429, 503) no cambia. Nada cambia fuera de `plataforma/auditoria`. `pnpm verificar` pasa.

## Fuentes

- Revisión independiente de las PR #319, #320 y #321 (2026-12-15), ítem o (bajo de la #320, decide una persona).
- [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md), «Límites»; técnico 9.1.4, 9.2.5 y 10.2; REQ-PLA-003.
- `origin/tarea/T1-291` (`276ad33`): `plataforma/auditoria/src/terceros.ts` (`comoSeAudita`, `ResultadoParaTerceros`, `UltimoAnclajeContrastado`, `recorrer` y su `contrastar`), `src/terceros.test.ts` (los dos tests citados) y `SPEC.md` («El último anclaje contrastado»).

## Notas

- Creada el 2026-12-15 por [T1-312](T1-312-plan-seguimientos-de-las-pr-319-a-321.md).
- **Humana:** `plataforma/auditoria` es zona marcada, cambia lo que se guarda en la cadena de auditoría y asserts de tests existentes, y depende de T1-291, humana.
- **Por qué una tarea bloqueada y no solo la fila del handoff:** la decisión es de una persona, pero si decide auditar, el cambio ya tiene criterio y no hace falta otra PR de plan; `bloqueada` evita que el orquestador la tome antes. Depende de T1-291 porque cambia `comoSeAudita`, que entra con la #320.
