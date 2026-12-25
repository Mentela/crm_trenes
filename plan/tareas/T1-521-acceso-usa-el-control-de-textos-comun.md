---
id: T1-521
titulo: Acceso usa el control de textos común
etapa: 1
modulo: modulos/acceso
estado: hecha
depende: [T1-520]
requisitos: [REQ-ACC-001]
requiere_humano: false
---

## Objetivo

Cuando el control de textos esté montado en la API para todos los módulos ([T1-520](T1-520-api-un-texto-que-la-base-no-admite-responde-422-en-todos-los-modulos.md)), la copia que tiene acceso sobra. Dos copias se van separando con el tiempo.

## Criterio de aceptación

- Acceso no tiene función ni gancho propios: usa los comunes.
- Sus tests por ruta siguen exigiendo lo mismo. Si para eso necesitan montar el control común, la nota dice cómo.
- `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- REQ-ACC-001.

## Notas

- Prioridad baja: no cambia lo que hace el sistema.
- Pedida por la sesión de revisión en la PR #531, 2026-12-25.

### Plan

1. Sacar la función y el gancho de acceso y ver en rojo los tests por ruta.
2. Montar la regla de `@crm/nucleo` en el entorno de los tests del módulo.
3. `SPEC.md`. Correr los tests del módulo y los de la API.

### Qué se hizo

- Se sacaron `modulos/acceso/src/dominio/textosAdmitidos.ts` y el gancho `preValidation` de `src/http/index.ts`. En la API, las rutas de acceso usan el control común de `apps/api/src/controlDeTextos.ts`, con la regla de `@crm/nucleo`.
- **Lo que responde la API no cambia** para los textos de las rutas de acceso: el mismo 422, con el mismo código y los mismos campos. La función común agrega un tope de 100 campos informados.
- `SPEC.md` dice que el módulo no tiene un control propio y dónde está el común.
- `docs/arquitectura.md` no se tocó: ninguna línea nombra la función ni el gancho de acceso.

### Cómo quedaron los tests por ruta

- `src/http/textosNoAdmitidos.test.ts` monta solo el plugin del módulo, y los límites no dejan importar `apps/api`. Por eso `src/entorno.test-utils.ts`, que ya arma la app de los tests, monta un gancho mínimo con `camposNoAdmitidos` y `textoNoAdmitido` de `@crm/nucleo`. En ese test solo cambió el comentario de arriba: ningún assert.
- **Qué siguen probando:** que los esquemas de acceso declaran cada campo de forma que la regla común lo encuentra, y que cada ruta responde 422 con el campo, sin repetir lo recibido y sin guardar nada.
- **Qué dejan de probar:** que el control esté montado de verdad. Si alguien lo saca de la API, estos tests siguen en verde. Tampoco prueban su lugar exacto entre los ganchos de la API ni la revisión de los esquemas al arrancar. Eso lo prueban `apps/api/src/textosNoAdmitidos.test.ts`, que recorre también las rutas de acceso, y `controlDeTextos.test.ts`. Se comprobó quitando el control de `apps/api/src/app.ts`, sin subirlo: falla el primero y nombra las rutas de acceso.

### Los tests de dominio: no se borró ninguno

Los tres de `modulos/acceso/src/dominio/textosAdmitidos.test.ts` quedan con los mismos asserts. Solo cambió el import (y un comentario): ahora prueban la función de `@crm/nucleo`.

La idea era borrarlos con la función, porque están repetidos. El control previo al commit (`scripts/assert-skip-check.sh`) lo frena y dice que mover o borrar tests lo decide una persona, con `PERMITIR_TESTS`. No se usó. Si una persona decide borrar el archivo, cada test ya tiene reemplazo en `plataforma/nucleo/src/textosAdmitidos.test.ts`:

| Test de acceso | Lo reemplazaría |
| --- | --- |
| «REQ-ACC-001: nombra cada campo, también en objetos anidados y en listas» | «REQ-PLA-003: nombra cada campo, también en objetos anidados y en listas»: misma entrada y mismo resultado |
| «REQ-ACC-001: no marca un texto bien formado, un valor ausente ni lo que el esquema no declara» | «REQ-PLA-003: no marca un texto bien formado, un valor ausente ni lo que el esquema no declara»: los tres primeros asserts. «REQ-PLA-003: un cuerpo que es solo un texto no nombra un campo vacío»: el cuarto, con las mismas dos entradas |
| «REQ-ACC-001: el error es un 422 con los campos y sin el texto recibido» | «REQ-PLA-001: lleva los campos y no el texto recibido»: misma entrada; exige el 422, el código, los campos y el mismo mensaje, que ahí se mira como `detail` |

### Límites

- Montado sin `apps/api`, el plugin de acceso ya no tiene este control. El único otro lugar que lo monta es `apps/datos-de-prueba/src/montaje.ts`, que carga datos de ejemplo escritos en el repo en una base de pruebas; los demás módulos ya estaban así ahí.

### Verificación

- Sin la función ni el gancho y antes de tocar el entorno, fallaban 29 de los 34 tests de `src/http/textosNoAdmitidos.test.ts`. Con el entorno al día pasan los 34.
- Por separado, en verde: `pnpm lint`, `pnpm -r --workspace-concurrency=2 typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest con `--maxWorkers=2` sobre `modulos/acceso`, `textosNoAdmitidos.test.ts`, `controlDeTextos.test.ts` y `composicion.test.ts` de la API, y el de `@crm/nucleo` (22 archivos, 284 tests). También pasan `apps/datos-de-prueba` y los tests del registro y del OpenAPI de la API (12 archivos, 1318 tests).
- La corrida completa del repo, con cobertura, queda para el CI. No se tocaron pantallas: sin Playwright.
- **Revisión:** la hizo quien escribió el código. En esta sesión no había subagentes, así que falta una lectura en contexto limpio.
- No cambió ningún assert de los tests que ya existían.
