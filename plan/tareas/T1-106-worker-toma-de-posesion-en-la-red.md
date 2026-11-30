---
id: T1-106
titulo: Worker: la red ferroviaria del worker recibe la toma de posesión, igual que la API
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-99, T1-41]
requisitos: []
requiere_humano: false
---

## Objetivo

Que `apps/worker/src/composicion.ts` arme `crearConsultasDeRed({ tomaDePosesion, empresaConcesionaria })` con la configuración de la concesión, como hace la API desde T1-99. Hoy el worker pasa solo la empresa y su ficha de ubicación devuelve `meta: null`.

## Criterio de aceptación

- La composición del worker pasa `tomaDePosesion` como fecha civil `AAAA-MM-DD`, tomada de la misma configuración que la API (`CONCESION_TOMA_DE_POSESION` o la que use `configuracionDeLosModulos`).
- Test del lado del worker: con la toma de posesión configurada, la ficha de un km con clase exigida devuelve `meta` distinta de null pasada la TdP.
- Si la variable no está en `infra/`, no se toca `infra/` (es archivo de control): se anota en Notas para una persona.

## Fuentes

- T1-99 (Notas, «Seguimiento… para otra tarea de `apps/worker`»).

## Notas

- Creada por T1-104 (2026-11-30).
- Depende de T1-41 (revisión de la PR #126): las dos cambian `apps/worker/src/composicion.test.ts` y, sin orden, la segunda chocaría con la primera.
