---
id: T1-524
titulo: Núcleo: el control de textos no recorre una lista que ya pasa su tope
etapa: 1
modulo: plataforma/nucleo
estado: lista
depende: [T1-519]
requisitos: [REQ-PLA-003, REQ-PLA-010]
requiere_humano: false
---

## Objetivo

El control de textos ([T1-519](T1-519-nucleo-la-funcion-que-dice-que-textos-no-admite-la-base.md)) recorre cada lista entera antes de que la validación mire `maxItems`. Con 128 MiB de números en `fotos` de `POST /ambiente/remediaciones/:id/cierre`, el proceso queda bloqueado entre 6 y 12 segundos; sin el control eran entre 2 y 4. Hace falta un usuario con permiso.

## Criterio de aceptación

- Una lista con más elementos que su `maxItems` no se recorre: la validación la rechaza después con 400.
- Con alternativas (`anyOf`, `oneOf`, `allOf`), vale el mayor de los topes. Si alguna alternativa de lista no tiene tope, se recorre.
- Un test comprueba que una lista que la validación aceptaría se mira siempre entera, también justo en el tope.
- La nota lleva el tiempo de antes y el de después con el caso de 128 MiB.
- No cambia ningún módulo. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003 y REQ-PLA-010.

## Notas

- Prioridad baja.
- Pedida por la sesión de revisión en la PR #535, 2026-12-25.
