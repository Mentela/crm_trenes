---
id: T1-15
titulo: Red ferroviaria: rutas HTTP de ramales por línea, tramos, ficha de ubicación, informe de carga y listados para relevar
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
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
