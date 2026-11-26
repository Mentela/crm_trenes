---
id: T1-60
titulo: API: punto de composición y montaje de red ferroviaria, sucesos, bienes, ambiente, peaje y acceso
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-04, T1-22, T1-42, T1-46, T1-58, T1-59]
requisitos: []
requiere_humano: false
---

## Objetivo

Crear `apps/api/src/composicion.ts` (ADR 0009 §2) y montar los módulos de la etapa 1 que no requieren a una persona: arma `crearConsultasDeRed()` y se lo pasa a las fábricas de sucesos y bienes. Los módulos se montan una vez; sus tareas siguientes solo suman rutas al plugin.

## Criterio de aceptación

- `composicion.ts` es el único lugar que arma dependencias entre módulos; `registro.ts` usa las fábricas de cada módulo.
- Tests de arranque: cada plugin queda registrado bajo su prefijo, toda ruta declara `config.permiso` y el OpenAPI incluye las rutas de los módulos.
- Ningún módulo recibe la implementación de otro módulo salvo por el puerto inyectado (revisión de imports).

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2
- `apps/api/src/registro.ts`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
