---
id: T1-185
titulo: Web: la API de prueba de sucesos valida el aviso con el mismo esquema que la API real
etapa: 1
modulo: apps/web
estado: hecha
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
- Plan (2026-12-02): (1) tests primero en `apps/web/src/onceDatosDePrueba.test.ts`, que ya monta la API real (`@crm/sucesos/http`) contra PostgreSQL: el esquema del cuerpo de `POST /sucesos` se toma de la ruta real con un hook `onRoute` (el módulo no publica `nuevoSuceso` por un export) y se compara con la réplica propiedad por propiedad; sin cada campo requerido, ramal fuera del `pattern` y hora más larga que el `maxLength` dan 400 en las dos; `km: "12.5"`, `danosViaM: "3"` y `afectaViaPrincipal: "true"` se coercionan igual (comparado en el detalle del suceso). (2) Réplica del esquema en `apps/web/e2e/esquema-del-aviso-de-prueba.ts` y validación con un Fastify con sus opciones por omisión (`inject` sobre una ruta que solo valida), así las opciones de Ajv son las de `apps/api` sin sumar dependencias. (3) La API de prueba valida con eso antes de la regla de los once datos; se borra la imitación a mano de la coerción (`aplicarEsquema`) de `once-datos-de-prueba.ts`.
- Hecho (2026-12-02): `esquema-del-aviso-de-prueba.ts` nuevo (réplica de `nuevoSuceso` + `validarAlta`); `api-sucesos-falsa.ts` valida el alta con él (400 con los errores de Ajv normalizados como `apps/api`) y después aplica `revisarAlta`, que ahora es solo la regla (422/201); 36 tests nuevos (REQ-SUC-001; 27 son la comparación propiedad por propiedad) en `onceDatosDePrueba.test.ts`, y los 21 anteriores siguen en verde contra la validación real de Ajv. El e2e de sucesos pasa (6 tests, 375 y 1280 px). Sin pantallas nuevas.
- Para más adelante (fuera de alcance, otro módulo): si `modulos/sucesos` publicara `nuevoSuceso` (por ejemplo en `@crm/sucesos/http`), la réplica se podría reemplazar por el import.
- Revisión (2026-12-02): esta sesión no tiene herramienta de subagentes, así que la revisión de `delta4c-dev:revision` la hizo el mismo agente con el rol de `revisor-codigo` (diff de 3 archivos de `apps/web/e2e` y el test). Sin problemas: el orden 401 → 403 → 400 de la API de prueba coincide con la real (identidad valida en `onRequest`, antes del esquema). `pnpm verificar` en verde (397 archivos, 3940 tests; en dos corridas anteriores falló solo `REQ-PLA-002` de `plataforma/db/src/plantilla.test.ts`, que mide menos de 1 s y pasa sola: la base compartida estaba cargada por otros agentes).
