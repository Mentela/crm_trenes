---
id: T1-185
titulo: Web: la API de prueba de sucesos valida el aviso con el mismo esquema que la API real
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-132]
requisitos: [REQ-SUC-001]
requiere_humano: false
---

## Objetivo

Baja prioridad. La revisión de la PR #185 (T1-132) marcó, como bajos, que la API de prueba de sucesos (`apps/web/e2e/api-sucesos-falsa.ts`) replica la regla de los once datos pero no el esquema del cuerpo del alta que valida la API real con ajv: no aplica `required`, el `pattern` del ramal, el `maxLength` de las horas ni la coerción de tipos de ajv en `km`, `danosViaM` y `afectaViaPrincipal`. Si la de prueba acepta un cuerpo que la real rechaza (o lo interpreta distinto), el e2e da verde con una pantalla que en producción falla.

## Criterio de aceptación

- La API de prueba valida el cuerpo del alta del aviso con el mismo esquema JSON que la ruta real de `modulos/sucesos` (importado por un export público del módulo si lo hay; si no, replicado con un test que compare los dos esquemas campo por campo), con las mismas opciones de ajv que Fastify por omisión (coerción de tipos y `removeAdditional`).
- Tests del lado de la API de prueba: sin un campo requerido, ramal fuera del `pattern` y hora más larga que el `maxLength` dan 400 como la real; `km: "12.5"`, `danosViaM: "3"` y `afectaViaPrincipal: "true"` se coercionan igual que en la real.
- El e2e de sucesos pasa.

## Fuentes

- Revisión de la PR #185 (T1-132), seguimientos de las 13:50 del 2026-12-01.
- SO-PE-001 V.1.1.1; REQ-SUC-001; criterio de T1-132.

## Notas

- Creada por T1-181 (2026-12-01). Automática: depende solo de T1-132 (automática); se toma después de integrar la PR #185.
