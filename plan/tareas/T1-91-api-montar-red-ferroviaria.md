---
id: T1-91
titulo: API: montar red ferroviaria con la base, la toma de posesión y la empresa concesionaria
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-15]
requisitos: []
requiere_humano: false
---

## Objetivo

Que las rutas de red ferroviaria (T1-15) respondan en la API real y que la ficha de ubicación (T1-14) calcule la clase meta. Hoy `apps/api/src/registro.ts` llama `crearPluginDeRedFerroviaria()` sin dependencias y `apps/api/src/composicion.ts` arma `crearConsultasDeRed()` sin la toma de posesión ni la empresa.

## Criterio de aceptación

- `registro.ts` monta el plugin de red ferroviaria con `db` y la toma de posesión de la configuración de la concesión; `GET /red/ramales`, `/red/tramos` y `/red/ficha` responden en un test de arranque de la API contra la base real.
- `composicion.ts` arma `crearConsultasDeRed({ tomaDePosesion, empresaConcesionaria })` con la configuración de la concesión (`tomaDePosesion` como fecha civil `AAAA-MM-DD`), igual que el worker; test: la ficha de un km con clase exigida devuelve `meta` distinta de null pasada la TdP.
- La API y el worker usan la misma empresa concesionaria para el responsable por defecto (test que compara las dos composiciones).

## Fuentes

- T1-14 y T1-15 (Notas)
- Revisión de las PR #91, #107 y #108
- `apps/api/src/registro.ts`, `apps/api/src/composicion.ts`, `apps/worker/src/composicion.ts`

## Notas

- Creada por T1-89 (2026-11-28), con los seguimientos de la revisión de la etapa 1 que el dueño mandó resolver ateniéndose al pliego.
