---
id: T1-170
titulo: Web: la API falsa del e2e atiende las situaciones de red y el e2e recorre la tira a 375 y 1280 px
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-169]
requisitos: []
requiere_humano: false
---

## Objetivo

El journey de red (`apps/web/e2e/red.spec.ts`) recorre hoy la tira en estado de error: la API falsa (`apps/web/e2e/api-red-falsa.ts`) no atiende `GET /red/situaciones`, que sumó T1-101, y la tira muestra «No pudimos traer la situación de los tramos». El e2e pasa, pero no cubre la tira con situación.

## Criterio de aceptación

- `api-red-falsa.ts` atiende `GET /red/situaciones?fecha&ramal` con la forma de `situacionesDelRamal` (`modulos/red-ferroviaria/src/http/esquemas.ts`): `{ fecha, ramal, situaciones }`, con datos de prueba coherentes con los tramos que ya sirve.
- `red.spec.ts` recorre la tira con situación a 375 × 812 y a 1280 × 800 px, con un ramal de prueba con tramos cortos (de menos de 100 m) y un hueco:
  - la página no tiene scroll horizontal (la tira se desplaza dentro de su caja), los botones de los tramos no se superponen y en el teléfono miden al menos 44 × 44 px (área táctil);
  - el foco vuelve al tramo al cerrar la ficha, también después de cambiar la fecha con la ficha abierta (T1-169);
  - reintento de la situación: `page.route` hace fallar una vez `GET /red/situaciones`, la tira se dibuja con «situación no disponible» y el reintento la trae;
  - reintento del dibujo del mapa: `page.route` bloquea una vez el chunk del dibujo y el «Reintentar» lo vuelve a pedir y dibuja (T1-169);
  - axe sin violaciones en los dos anchos.
- Ningún assert existente de `red.spec.ts` se afloja. `pnpm --filter @crm/web e2e` y `pnpm verificar` pasan.

## Fuentes

- Notas de T1-101 («Pendiente fuera del módulo»); revisión de la tanda que integró la PR #181, 2026-12-01.
- WCAG 2.2: 1.4.10 (reflujo), 2.4.3 (orden del foco) y 2.5.8 (tamaño del objetivo); estándar de UI de Delta 4C.

## Notas

- Creada por T1-165 (2026-12-01). Depende de T1-169 por el foco tras cambiar la fecha y el reintento real del chunk del mapa: sin eso, esos dos pasos del e2e fallan.
- T1-101 lo comprobó con un spec temporal a 375 y 1280 px; esta tarea lo deja fijo en el journey.
