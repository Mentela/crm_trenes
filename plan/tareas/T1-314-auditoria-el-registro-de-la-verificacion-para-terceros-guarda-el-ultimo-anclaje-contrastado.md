---
id: T1-314
titulo: Auditoría: el registro de la verificación para terceros guarda la secuencia del último anclaje contrastado
etapa: 1
modulo: plataforma/auditoria
estado: lista
depende: [T1-291]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión independiente de la PR #320 (T1-291, `origin/tarea/T1-291`, `276ad33`), 2026-12-15, hallazgo bajo. **Decidido el 2026-12-15 por la sesión de revisión, por delegación de Lorenzo: se audita la secuencia.** T1-291 suma `ultimoAnclajeContrastado` a la respuesta de `verificarParaTerceros` (`plataforma/auditoria/src/terceros.ts`), pero por su criterio («lo que se audita no cambia») el registro `verificar-cadena` guarda el resultado sin esa secuencia: `comoSeAudita` lo arma campo por campo con `{ estado, hasta, primerError? }`. Así, la cadena de auditoría no permite reconstruir **contra qué anclaje se contrastó la respuesta que recibió la CNRT**: después solo se puede aproximar con los anclajes publicados, y no con certeza (la lectura del proveedor perezoso pudo venir de la caché y el corte depende de `hasta` y del primer error).

Lo que se le responde a la CNRT tiene efecto legal y el registro tiene que permitir reconstruirlo aunque el bucket cambie después (caché del proveedor o republicación, [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md)). Se audita **solo la secuencia** (el mismo valor que la respuesta), nunca la huella del anclaje: con la secuencia el anclaje queda determinado, porque la clave canónica se deriva de la secuencia y los anclajes tienen COMPLIANCE y una sola versión por clave, así que una republicación es una segunda versión, que es manipulación y da 503 antes del recorrido (ADR 0021, puntos 1 a 3). La decisión está en `plan/decisiones.md` («Aceptadas por delegación», 2026-12-15) y en la sección a de `plan/handoff-cierre.md`.

## Criterio de aceptación

- `comoSeAudita` suma `ultimoAnclajeContrastado` en `integra` y en `rota` (el mismo valor que la respuesta, `null` incluido), sigue armando el resultado campo por campo y nunca guarda la huella del anclaje ni la de un registro (técnico 10.2: solo el estado; ADR 0021, «Límites»). `no-existe` no la lleva, como en la respuesta.
- Tests con `REQ-PLA-003` en el título, contra PostgreSQL real: con anclajes en las secuencias 2 y 4 y una cadena que llega al menos a 4, con `hasta` 4 el registro `verificar-cadena` guarda `ultimoAnclajeContrastado: 4`, con `hasta` 3 guarda 2, con un anclaje distinto el `rota` guarda la secuencia del anclaje que no coincidió y sin anclajes dentro de `hasta` guarda `null`; en todos, el registro sigue la cadena (`verificarCadena` íntegra) y el valor auditado es igual al de la respuesta.
- **Asserts existentes que cambian (por eso la tarea es humana):** los de `terceros.test.ts` que hoy fijan el resultado auditado sin la secuencia, con el comentario «Lo que se audita no cambia (T1-291)», en «REQ-PLA-003: la llamada aceptada queda auditada con quién, la autoridad, hasta qué secuencia y el resultado» y en «REQ-PLA-003: el plazo que vence después del lote N corta tras exactamente N lotes; sin vencer, el mismo pedido termina». Cambia el valor esperado del `resultado` auditado (suma la secuencia), no se aflojan: siguen con `toEqual` exacto; los títulos no cambian. La PR lista cada assert cambiado y el motivo (la decisión).
- `plataforma/auditoria/SPEC.md` deja de decir «Lo que se audita no cambia» y dice qué se audita y por qué (la decisión por delegación del 2026-12-15, con su motivo: reconstruir lo respondido a la CNRT; y por qué basta la secuencia: ADR 0021, puntos 1 a 3). El orden de los rechazos (403, 422, 429, 503) no cambia. Nada cambia fuera de `plataforma/auditoria`. `pnpm verificar` pasa.

## Fuentes

- Revisión independiente de las PR #319, #320 y #321 (2026-12-15), ítem o (bajo de la #320); decisión de la sesión de revisión, por delegación de Lorenzo, 2026-12-15.
- [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md), «Límites»; técnico 9.1.4, 9.2.5 y 10.2; REQ-PLA-003.
- `origin/tarea/T1-291` (`276ad33`): `plataforma/auditoria/src/terceros.ts` (`comoSeAudita`, `ResultadoParaTerceros`, `UltimoAnclajeContrastado`, `recorrer` y su `contrastar`), `src/terceros.test.ts` (los dos tests citados) y `SPEC.md` («El último anclaje contrastado»).

## Notas

- Creada el 2026-12-15 por [T1-312](T1-312-plan-seguimientos-de-las-pr-319-a-321.md).
- **Humana:** `plataforma/auditoria` es zona marcada, cambia lo que se guarda en la cadena de auditoría y asserts de tests existentes, y depende de T1-291, humana.
- **Decisión (2026-12-15, sesión de revisión, por delegación de Lorenzo):** se audita. Estuvo `bloqueada` hasta la decisión; la fila pasó de «Pendientes de revisar» a «Aceptadas por delegación» en `plan/decisiones.md` y a la redacción de las aceptadas en la sección a del handoff.
- **No se incluye la clave, la versión ni la huella del anclaje:** la sesión pidió «clave, versión y huella del anclaje», pero choca con la regla de T1-291 (`SPEC.md`: «Solo la secuencia: nunca la huella del anclaje ni la de un registro») y con el técnico 10.2 (solo el estado); `UltimoAnclajeContrastado` es `number | null`. Se aplica lo conservador: solo la secuencia. Guardar la huella o la versión queda pendiente de confirmar con la sesión de revisión; si se quiere, va con ADR nuevo.
