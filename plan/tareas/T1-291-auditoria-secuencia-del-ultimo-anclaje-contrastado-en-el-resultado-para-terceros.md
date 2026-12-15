---
id: T1-291
titulo: Auditoría: el resultado de verificarParaTerceros trae la secuencia del último anclaje contrastado, para que la CNRT la coteje con su copia
etapa: 1
modulo: plataforma/auditoria
estado: hecha
depende: [T1-288]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Opcional, por la revisión de la PR #301 (2026-12-14) sobre el [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md). Hoy `verificarParaTerceros` (`src/terceros.ts`) responde `ResultadoParaTerceros` (`src/terceros.ts`, línea 96) con el estado y `hasta`, sin decir contra qué anclaje se contrastó la cadena. La CNRT recibe además la huella de cada anclaje por su propia vía (ADR 0021, «Límites»: eso no lo contrasta la API). Si el resultado trae la **secuencia del último anclaje contrastado**, la CNRT puede cotejarla con su copia y ver que la verificación usó un anclaje que ella conoce, y no uno preparado para una cadena reescrita.

## Criterio de aceptación

- `ResultadoParaTerceros` suma, en los estados `integra` y `rota`, la secuencia del último anclaje con el que se contrastó la cadena dentro de `hasta` (por ejemplo `ultimoAnclajeContrastado: number`); la tarea fija el nombre, el lugar y qué se responde si ningún anclaje cae dentro de `hasta` (por ejemplo `null`), y lo documenta en `SPEC.md`. Solo la secuencia: nunca la huella del anclaje ni la de un registro (la CNRT ya tiene la huella por su vía; técnico 10.2: solo el estado).
- La secuencia sale de los anclajes que recibió la función (el proveedor perezoso de [T1-288](T1-288-auditoria-leeranclajes-compartido-y-proveedor-perezoso-de-anclajes-en-verificarparaterceros.md)) y efectivamente comparados con `contraAnclajes` (`src/cadena.ts`, líneas 38 a 41) durante el recorrido; un anclaje posterior a `hasta` no cuenta.
- El orden de los rechazos (403, 422, 429, 503) y lo que se audita no cambian.
- Tests con `REQ-PLA-003` en el título, contra PostgreSQL real: con una cadena que llega al menos a la secuencia 4 (si termina antes, un anclaje en 4 da `rota` con `cadena-recortada`, `terceros.ts`, línea 420) y anclajes en las secuencias 2 y 4, con `hasta` 4 el resultado `integra` trae 4; con `hasta` 3, trae 2; con un anclaje distinto, el resultado `rota` trae la secuencia contrastada hasta el error según lo que fije la tarea; sin anclajes dentro de `hasta`, el valor fijado para ese caso. Los tests existentes de `terceros.test.ts` se amplían para la forma nueva sin aflojar ninguna expectativa.
- Ningún test existente se afloja. Nada cambia fuera de `plataforma/auditoria`. `pnpm verificar` pasa.

## Fuentes

- [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md), «Límites» y «Consecuencias»; revisión de la PR #301 (2026-12-14); técnico 9.1.4 y 10.2; REQ-PLA-003.
- Verificado contra `origin/desarrollo` (`56a085b`): `plataforma/auditoria/src/terceros.ts` (`ResultadoParaTerceros`, línea 96; `contraAnclajes` usado en las líneas 392 y 407) y `src/cadena.ts` (`contraAnclajes`, líneas 38 a 41).

## Notas

- Creada el 2026-12-14 por T1-257, a pedido de la revisión de la PR #301. Es **opcional**: T1-257 no depende de ella.
- **Humana:** `plataforma/auditoria` es zona marcada (`docs/automatizacion.md`), cambia lo que la CNRT recibe de la verificación (técnico 10.2) y depende de T1-288, humana (instrucción 9 de T0-30).
- Si la ruta de T1-257 ya está montada cuando se tome, el esquema del OpenAPI de la ruta (`apps/api/src/openapi.ts`) se actualiza en otra tarea de `apps/api`.

### Plan y resultado (2026-12-15, agente autónomo)

Decisiones que la tarea dejaba fijar (documentadas en `plataforma/auditoria/SPEC.md`, «Verificación para terceros»):

- **Nombre y lugar:** `ultimoAnclajeContrastado: number | null` (tipo `UltimoAnclajeContrastado`), siempre presente en `integra` y `rota` de `ResultadoParaTerceros`; `no-existe` no lo trae.
- **Qué cuenta:** solo un anclaje recibido en `anclajes` (lista fija o lectura del proveedor perezoso) y efectivamente comparado con `contraAnclajes` en `recorrer()`, también el de la secuencia 0 (génesis). Uno posterior a `hasta` o al primer error no se compara y no cuenta.
- **Con `rota`:** con `anclaje-distinto`, la secuencia del anclaje que no coincidió (la misma de `primerError`, porque sí se contrastó); con otro error, el último anclaje anterior al registro fallido; con `cadena-recortada`, el último contrastado dentro de la cadena (el anclaje posterior al final no se contrasta con ningún registro).
- **Sin anclajes dentro de `hasta`:** `null`.
- **Solo la secuencia**, nunca una huella (técnico 10.2).
- **Lo que se audita no cambia:** el `resultado` de `verificar-cadena` se arma campo por campo (`comoSeAudita`) sin la secuencia nueva, así el registro es el mismo que antes. Si una persona prefiere auditar también esta secuencia, es un cambio de una línea en `comoSeAudita` y su test. El orden 403/422/429/503 no cambia.

Hecho:

- `plataforma/auditoria/src/terceros.ts`: tipo, seguimiento en `recorrer()` con `contrastar()`, y `comoSeAudita()` para el registro.
- Tests nuevos en `terceros.test.ts` (REQ-PLA-003, PostgreSQL real): anclajes en 2 y 4 con `hasta` 4 → 4; `hasta` 3 → 2; `hasta` 1 o sin anclajes → `null`; anclaje distinto en 4 → `rota` con 4; distinto en 2 → 2 (el 4 ya no se contrasta); génesis (0) distinto e igual; `no-existe` sin el campo; registro alterado en 3 con anclajes 2 y 4 → 2; `cadena-recortada` → 2; y el registro auditado sin el campo.
- Tests existentes de `terceros.test.ts` y `anclajes.test.ts` ampliados con el valor exacto esperado de `ultimoAnclajeContrastado` (ninguna expectativa aflojada; los que comparaban el registro con `resultado: respuesta` ahora lo comparan con el resultado explícito sin el campo, y además fijan la respuesta completa).
- La ruta de la API (T1-257) todavía no está montada en `apps/api`: si al montarla hay un esquema OpenAPI, sumar el campo es otra tarea de `apps/api`.
- Verificación: `pnpm verificar` en verde (455 archivos, 4863 tests; lint, tipos, límites y trazabilidad ok). Una primera corrida tuvo 4 archivos de otros módulos con `ECONNREFUSED` por un reinicio del Postgres compartido; pasaron al repetirlos y en la corrida completa siguiente.
- Revisión: no hubo herramienta de subagentes en la sesión; se aplicó el rol `revisor-codigo`/`revisor-seguridad` sobre el diff sin hallazgos de correctitud ni de exposición (la respuesta sigue sin huellas: `sinNadaDeLaCadena` lo cubre en los tests nuevos).
