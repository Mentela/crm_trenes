---
id: T1-333
titulo: Web: el e2e del botón de cierre del aviso flotante en el teléfono mide después de la animación de entrada
etapa: 1
modulo: apps/web
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

El e2e «en el teléfono, un aviso flotante se cierra con un botón de 44 × 44 px» (`apps/web/e2e/tactil.spec.ts:109`) falló en CI en la PR #338 (T1-322) con 43,99 px. Mide en cuanto el aviso aparece (`toHaveCount(1)`, `:113`), mientras `.flotante` corre la animación `flotante-entra` (`plataforma/ui/src/avisos/avisos.css:35`, que desplaza el aviso con `translate`; `@keyframes` en `:43-48`), y `medir` (`:23`) compara sin redondear a propósito («43,99 px no cuenta como 44», `:37`). Es una medición tomada a mitad de una transición, no un botón chico: con la animación terminada mide 44.

## Criterio de aceptación

- El test espera a que terminen las animaciones del aviso antes de medir (por ejemplo, `await avisos.locator(".flotante").evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))`) o emula `reducedMotion: "reduce"` antes de abrir el aviso (`page.emulateMedia`, como `apps/web/e2e/cuenta.spec.ts:239`; `avisos.css:50-54` deja la animación en `none`). La tarea elige uno y lo dice en un comentario del test.
- **Sin tocar el assert, el título ni `MINIMO_TACTIL`**, ni `medir` ni `todosTactiles` (`:46`): el cambio es solo cuándo se mide.
- Si otros tests de `tactil.spec.ts` miden controles que entran con animación, se les aplica lo mismo con el mismo ayudante (se nombran en la PR); si no, no se tocan.
- El e2e corre en verde varias veces seguidas en el proyecto `movil-375` (por ejemplo `--repeat-each=20` sobre ese test), y la PR lo cuenta.
- `pnpm verificar` y `pnpm --filter @crm/web e2e` en verde.

## Fuentes

- Falla de CI de la PR #338 (T1-322), 2026-12-15.
- WCAG 2.2: 2.5.8 (y el mínimo de 44 px del estándar `delta4c-dev:ui` en el teléfono).
- Código leído en `origin/desarrollo` (`60d08e7`): `apps/web/e2e/tactil.spec.ts`, `apps/web/e2e/cuenta.spec.ts` y `plataforma/ui/src/avisos/avisos.css`.

## Notas

- Creada el 2026-12-15 por [T1-329](T1-329-plan-seguimientos-de-las-pr-336-a-344.md).
- **Automática:** cambia la preparación de un e2e, no su assert ni su título. Frena integraciones (CI intermitente), por eso es tarea de la etapa y no fila de la sección e.
- **Hecho (2026-12-17):** se eligió **esperar las animaciones** y no emular `reducedMotion: "reduce"`, para medir lo que ve quien no pidió menos movimiento (lo dice el comentario del ayudante). `apps/web/e2e/tactil.spec.ts` suma el ayudante `sinAnimaciones(region)`: espera `finished` de las animaciones finitas de la región y su subárbol (`getAnimations({ subtree: true })`; las infinitas, como el giro del botón ocupado o el esqueleto, se excluyen porque no terminan, y una cancelada no se espera). Se llama justo antes de `todosTactiles` en:
  - «en el teléfono, un aviso flotante se cierra con un botón de 44 × 44 px» (`.flotante` entra con `flotante-entra`).
  - «en el teléfono, el menú tiene enlaces, cuenta y cierre de 44 × 44 px»: el cajón (`cajon-entra`, `translateX`) y el menú de cuenta (`menu-cuenta-entra`, `translate`) también entran con animación.
  - Los otros dos tests (sistema de diseño y acceso) miden controles sin animación de entrada: no se tocan.
  - Sin cambios en asserts, títulos, `MINIMO_TACTIL`, `medir` ni `todosTactiles`.
- **Verificación:** `playwright test e2e/tactil.spec.ts --project=movil-375 --repeat-each=20`: 80 passed. `pnpm verificar` y `pnpm --filter @crm/web e2e` en verde (detalle en la PR).
