---
id: T1-620
titulo: API: plazos propios en dos tests y límite de los ganchos con done
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-593]
requisitos: []
requiere_humano: false
---

## Objetivo

Con la máquina cargada fallaron `fallasEnElLog.test.ts` y el 413 por partes de `topesAntesDeParsear.test.ts`. La causa del primero quedó sin comprobar. Además, un gancho `onSend` que llama a `done` dos veces deja un error sin atender.

## Criterio de aceptación

- Esas esperas tienen su propio plazo. Solo cambia cuánto espera el test: si el 413 mide que el corte llega a tiempo, se sigue comprobando.
- Si el primero vuelve a fallar, el test guarda el error completo.
- El límite de `onSend` con `done` está escrito donde lo ve quien agrega un gancho y, si es simple, un control rechaza los que usan `done`.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Notas

- No es sensible. Prioridad media.
- Decidida por la sesión de revisión en la PR #610, 2026-12-29, por delegación.
