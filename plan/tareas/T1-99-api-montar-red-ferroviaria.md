---
id: T1-99
titulo: API: montar red ferroviaria con la base, la toma de posesión y la empresa concesionaria
etapa: 1
modulo: apps/api
estado: hecha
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

- Creada por T1-97 (2026-11-28), con los seguimientos de la revisión de la etapa 1 que el dueño mandó resolver ateniéndose al pliego.
- Plan (2026-11-28): 1) test de arranque de la API (`apps/api/src/redFerroviaria.test.ts`, `crearApp` + `componerModulos` contra base efímera migrada) con una concesión distinta de la de desarrollo; 2) `composicion.ts` arma una sola vez `ConcesionDeLaRed` (`tomaDePosesion` civil + `empresaConcesionaria`) y la usa para el puerto y para el plugin; 3) `registro.ts` monta el plugin con `db` y esa concesión; 4) refuerzo de `composicion.test.ts` (la red ya registra rutas y figuran en el OpenAPI).
- Hecho: `registro.ts` pasa `db()`, `tomaDePosesion` y `empresaConcesionaria` a `crearPluginDeRedFerroviaria`; `/red/ramales`, `/red/tramos` y `/red/ficha` responden 200 con token y 401 sin él. `composicion.ts` arma `crearConsultasDeRed({ tomaDePosesion, empresaConcesionaria })`. La TdP de la configuración es un instante con zona: se pasa como la fecha civil en America/Argentina/Buenos_Aires (`fechaCivilDeLaTomaDePosesion`), no la de UTC; el test usa una TdP a las 22 h del 31/12 para que el error de un día se note en la clase meta (técnico 26.2.6: recibida hasta 2026-12-30, exigida desde 2026-12-31).
- Comparación API/worker: un test no puede importar otra app (`pnpm limites`: «nadie importa una app»), así que el test compara el código de las dos composiciones (las dos pasan `configuracion.concesion.empresa` como `empresaConcesionaria`) y de las dos configuraciones (misma variable `CONCESION_EMPRESA` y mismo valor de desarrollo), y comprueba en la API real que el responsable por defecto de la ficha es esa empresa.
- Seguimiento (fuera del alcance de `apps/api`, para otra tarea de `apps/worker`): el worker arma `crearConsultasDeRed` solo con la empresa, sin la toma de posesión, así que su ficha devuelve `meta: null`. El criterio dice «igual que el worker», pero hoy el worker no la pasa. Una comparación en ejecución de las dos composiciones pediría una composición de la red compartida en `plataforma/` o un test del lado del worker.
- Los datos del test (tramo, cambio y segmento de clase) se cargan con SQL en el esquema `red_ferroviaria`, porque el paquete del módulo no exporta `aplicacion/` y no tiene rutas de escritura; `pnpm limites` solo controla esquemas ajenos dentro de `modulos/`.
- Revisión: en esta sesión no había herramienta de subagentes; la revisión con el rol `revisor-codigo` se hizo en el mismo contexto sobre el diff.
- Verificación: `pnpm verificar` en verde (302 archivos, 2793 tests; límites y trazabilidad ok). Las dos corridas anteriores fallaron solo en `plataforma/db/src/plantilla.test.ts` (REQ-PLA-002, crear una base en menos de 1 s) por la carga de la máquina compartida con otros agentes (load average 20 a 36 en 4 CPU); corrido solo pasa, y la tercera corrida completa pasó sin cambios.
