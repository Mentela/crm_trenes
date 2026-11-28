---
id: T1-15
titulo: Red ferroviaria: rutas HTTP de ramales por línea, tramos, ficha de ubicación, informe de carga y listados para relevar
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-14]
requisitos: []
requiere_humano: false
---

## Objetivo

Exponer la red por HTTP en el plugin del módulo, incluido el listado `GET /red/ramales` que espera el selector de alcance de la web (T0-33 lo dejó deshabilitado hasta que exista).

## Criterio de aceptación

- `GET /red/ramales` devuelve los ramales por línea filtrados por el alcance del usuario (`filtroDeAlcance` de `@crm/identidad`, en SQL).
- Rutas de tramos, ficha de ubicación (por ramal y km o por coordenada, con fecha), informe de carga y los listados para relevar (huecos, sin dato, calibración).
- Cada ruta declara `config.permiso`, valida la entrada con esquema, devuelve errores RFC 9457 y aparece en el OpenAPI; tests de integración contra la base con un usuario fuera de alcance que no ve ramales ajenos.

## Fuentes

- `apps/api/src/salud.ts` (ruta con test)
- Skill `/delta4c-dev:api`
- `plan/tareas/T0-33-web-selector-alcance.md`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Plan (T1-15, autónomo): 1) lecturas con alcance en `src/aplicacion/lecturas.ts` (ramales por línea, tramos paginados, versiones, ficha, importaciones, listados para relevar); 2) esquemas JSON en `src/http/esquemas.ts`; 3) rutas en `src/http/index.ts`; 4) tests de integración contra la base en `src/http/rutas.test.ts`; 5) SPEC.md.
- Hecho: nueve rutas `GET` bajo `/red` (`ramales`, `tramos`, `tramos/:tramoId`, `ficha`, `importaciones`, `importaciones/:importacionId`, `relevar/huecos`, `relevar/sin-dato`, `relevar/calibracion`), cada una con `config.permiso` (`leer` sobre `red-ferroviaria.red`), querystring y params con esquema, respuestas problem+json y entrada en el OpenAPI. El alcance va en SQL con `condicionDeAlcance` sobre `filtroDeAlcance` (línea y ramal); la empresa no restringe la red porque son datos maestros no reservados (ADR 0009 §2), salvo un alcance sin empresas, que no ve nada. Lo de otra línea o ramal responde 404. Nunca sale el autor de un cambio ni el actor de una importación. `leerVersiones` suma la opción `limite` para paginar los tramos con cursor sobre (ramal, km, vigencia, id).
- Decisiones: un informe de carga es de una línea entera, así que con el ramal restringido no se ve (la tabla `importaciones` no tiene ramal y `condicionDeAlcance` niega lo que no puede comprobar). En los listados para relevar los grupos por línea se filtran por ramal y su total de km se recalcula con lo visible. `distanciaKm` de la ficha vale 1 por omisión (radio de búsqueda de la pantalla, no una regla del pliego). Una coordenada sin ramal se proyecta al ramal más cercano de toda la red; si queda fuera del alcance, 404 (el usuario puede pedir su ramal).
- Pendiente fuera del módulo (otra tarea, `apps/api`): `crearPluginDeRedFerroviaria` monta las rutas solo si recibe `db`, y `apps/api/src/registro.ts` todavía lo llama sin dependencias. Hay que cambiarlo a `plugin: ({ db, concesion }) => crearPluginDeRedFerroviaria({ db: db(), tomaDePosesion: <TdP de la concesión como AAAA-MM-DD> })` para que las rutas queden expuestas; después T1-63 habilita los ramales en el selector.
- Revisión: no hubo herramienta para lanzar subagentes en esta sesión; la revisión de código y seguridad de `/delta4c-dev:revision` se hizo con los criterios de `revisor-codigo` y `revisor-seguridad` sobre el diff. Hallazgo corregido: un alcance con la lista de empresas vacía veía la red (ahora no ve nada; test).
- Verificación: `pnpm verificar` en verde (ver la PR).
