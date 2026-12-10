---
id: T1-245
titulo: Web: axe al pasar a otro suceso con datos reservados y los 400 de esquema de la lectura como la API real
etapa: 1
modulo: apps/web
estado: hecha
depende: [T1-214]
requisitos: [REQ-SUC-024]
requiere_humano: true
---

## Objetivo

Dos pedidos de la sesión de revisión del 2026-12-09 sobre la PR #243 (T1-214), decididos por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Paso 6 del e2e de datos reservados y la `key` del detalle»), sobre `apps/web/e2e/` tal como queda en `origin/tarea/T1-214` (`1bed233`):

1. **axe en el paso 6.** El journey «REQ-SUC-024: con el rol de datos reservados…» (`sucesos.spec.ts`, línea 571) llama a `accesibleEnLosDosTemas` (líneas 533 a 540) en los pasos 2 a 5, pero no en el 6 (líneas 663 a 697), que pasa al segundo suceso con `history.go(-2)`: ni con el segundo suceso sin datos reservados visibles (botón «Ver datos reservados», nada leído) ni después de leer los del segundo.
2. **Los 400 de esquema de la lectura no son los de la real.** `leerReservados` de la API de prueba (`api-sucesos-falsa.ts`, líneas 494 a 522) arma el 400 a mano (`typeof pedido.motivo !== "string"`, siempre con `must have required property 'motivo'`), mientras que la real valida con `pedidoDeLectura` (`modulos/sucesos/src/http/esquemasDeDatosReservados.ts`, líneas 20 a 31: `required`, `additionalProperties: false`, `motivo` texto de hasta 2000) y las opciones de Ajv de Fastify (`coerceTypes: "array"`, `removeAdditional: true`). Por ejemplo, la real convierte un `motivo` numérico en texto en vez de rechazarlo, responde 400 a un motivo de más de 2000 caracteres (la de prueba, 422) y da otro mensaje según el error. El alta ya se valida así (`esquema-del-aviso-de-prueba.ts`, `validarAlta`, T1-185).

## Criterio de aceptación

- En `sucesos.spec.ts`, el paso 6 llama a `accesibleEnLosDosTemas(page)` en los dos estados: con el segundo suceso a la vista sin datos reservados visibles (después de comprobar que `leidos` no está y que `ver` es visible) y con los datos del segundo ya leídos (después de comprobar «Testigo: Persona Sintética C»). axe sin violaciones y sin scroll horizontal, a 375 y 1280 px (los proyectos de `playwright.config.ts`), en los dos temas. Ningún assert existente se cambia ni se afloja.
- La lectura de la API de prueba valida el cuerpo con el esquema de la real y las mismas opciones de Ajv, como `validarAlta`: una réplica de `pedidoDeLectura` en `e2e/` (o en `esquema-del-aviso-de-prueba.ts`) y su validador con Fastify, con el 400 normalizado como la real (`TITULO_DEL_400`, `campo` del `instancePath` o de `missingProperty`). `apps/web` no importa archivos internos de `modulos/sucesos` (`CLAUDE.md`, «Arquitectura»): para que la réplica no se aparte, un test en `apps/web/src/` la compara con el esquema que registra la ruta real (`@crm/sucesos/http` con un hook `onRoute`), como hace `src/onceDatosDePrueba.test.ts` con el alta. El orden de la real se mantiene: 403 sin el rol, 400 del esquema, 404 sin el suceso, 422 `motivo-obligatorio`.
- Casos medidos contra la real con el mismo esquema (test de comparación o e2e con `postDesdeLaPagina`): cuerpo sin `motivo`, `motivo` numérico, `motivo` objeto, `motivo` de 2001 caracteres y una propiedad extra; la de prueba responde el mismo estado y el mismo `errores` que la real. Si la real hace algo que la pantalla no puede mandar, se anota en Notas.
- `pnpm --filter @crm/web e2e` y `pnpm verificar` pasan.

## Fuentes

- Revisión de la PR #243 (T1-214), sesión del 2026-12-09.
- REQ-SUC-024; Ley 25.326; WCAG 2.2 AA; estándar de UI y de e2e de delta4c-dev; T1-185 y T1-132 (la API de prueba responde como la real).
- Verificado contra `origin/tarea/T1-214` (`1bed233`): `apps/web/e2e/sucesos.spec.ts` (líneas 533 a 540, 571 y 663 a 697) y `api-sucesos-falsa.ts` (líneas 494 a 522); contra `origin/desarrollo` (`a43ebf2`): `apps/web/e2e/esquema-del-aviso-de-prueba.ts` (cabecera y `validarAlta`), `apps/web/src/onceDatosDePrueba.test.ts` y `modulos/sucesos/src/http/esquemasDeDatosReservados.ts` (líneas 20 a 31).

## Notas

- Creada por T1-243 (2026-12-09). Separada de T1-244 (`modulos/sucesos`, la `key` del detalle) porque esto es de `apps/web`: un módulo por tarea.
- Humana: depende de T1-214 (humana, PR #243 sin integrar; ADR 0012, «Contexto», punto 1; T0-30, criterio 9). Solo agrega asserts y valida mejor la API de prueba.
- `apps/web/playwright.config.ts` es archivo de control (`docs/automatizacion.md`, paso «Evaluar», «configs»): no se toca.
- Hecha (2026-12-10). Plan: (1) tests de comparación primero en `apps/web/src/onceDatosDePrueba.test.ts`; (2) réplica del esquema y validador; (3) la API de prueba lo usa; (4) axe en el paso 6 del e2e.
  - `e2e/esquema-del-aviso-de-prueba.ts`: `ESQUEMA_DE_LA_LECTURA` (réplica de `pedidoDeLectura`, con su descripción) y `validarLectura`, con el mismo Fastify y las mismas opciones de Ajv que `validarAlta` (el validador ahora recibe el esquema).
  - `e2e/api-sucesos-falsa.ts`: `leerReservados` valida con `validarLectura`; el 400 sale con `TITULO_DEL_400`, `codigo: "validacion"` y los `errores` normalizados como la real; el 404 de la lectura, con el título y el código de la real («Suceso no encontrado», `no-encontrado`).
  - **Orden medido contra la real:** 403 sin el rol, 400 del esquema, **422 del motivo y después 404** sin el suceso: `leerDatosReservados` llama a `validarMotivoDeLectura` antes de `sucesoAutorizado`. El criterio decía «404 sin el suceso, 422 `motivo-obligatorio`»; se siguió a la real, y el test lo fija.
  - `src/onceDatosDePrueba.test.ts`: toma el esquema de la ruta real con `onRoute` y lo compara con la réplica; compara estado, título, código y `errores` de las dos para: con motivo, sin `motivo`, `motivo` numérico (las dos lo convierten en texto y leen), `motivo` objeto, 2001 caracteres (400), 501 caracteres y solo espacios (422), propiedad extra (las dos la descartan y leen; sin motivo, 400) y el orden 403/400/422/404. Para que la real acepte el rol `datos_reservados`, el verificador del test recibe `empresaConcesionaria`.
  - `e2e/sucesos.spec.ts`, paso 6: `accesibleEnLosDosTemas(page)` con el segundo suceso sin nada leído y con lo del segundo leído. Ningún assert existente cambió.
  - Lo que la pantalla no puede mandar: solo manda `{ motivo: <texto> }` y no lo manda vacío, así que el motivo numérico u objeto, la propiedad extra y los 2001 caracteres se cubren en el test de comparación, no en el e2e.
  - Con las dos pasadas nuevas de axe, el journey superaba los 90 s de `test.slow()` con la máquina cargada (unos 9 s por pasada en los dos temas, medido en la traza): se cambió por `test.setTimeout(150_000)` en ese test. Ningún assert cambió.
  - Verificación: `pnpm verificar` en verde (421 archivos, 4268 tests). e2e de `sucesos.spec.ts`: los cuatro tests de REQ-SUC-024 pasan a 375 y 1280 px. Mientras corría, la máquina estaba cargada (load average de 40 a 130 en 4 núcleos, con otros agentes en paralelo) y otros journeys que esta tarea no toca daban timeout de forma intermitente. Además, el puerto por omisión del e2e (5741) lo usaba otro worktree: se corrió con `PUERTO_E2E=6345`.
  - REQ-SUC-024 ya estaba en `Estado: hecho`; no se tocó.
  - Revisión: en esta sesión no había herramienta de subagentes; el mismo agente aplicó el rol `revisor-codigo` sobre el diff, sin hallazgos de correctitud.
