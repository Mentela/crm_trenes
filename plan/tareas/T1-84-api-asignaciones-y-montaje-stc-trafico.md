---
id: T1-84
titulo: API: inyectar AsignacionesDeRed en identidad y montar STC y tráfico con el control de arranque
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-06, T1-61, T1-81, T1-82, T1-83, T1-92, T1-93, T1-121]
requisitos: [REQ-RED-006, REQ-STC-002]
requiere_humano: true
---

## Objetivo

Completar la composición de `apps/api` con lo que requiere a una persona: inyectar la implementación de red ferroviaria (T1-06) en el plugin de identidad (T1-83) y montar STC y tráfico, con el arranque que falla si la configuración del STC no sirve para producción.

## Criterio de aceptación

- Un subcontratista de ramal ve solo sus ramales en los listados (test de integración con un responsable registrado en red ferroviaria); si la consulta falla, no ve nada.
- En producción, la API no arranca si una línea tiene el simulador o una licencia vencida, con un mensaje que dice cuál.
- Los plugins de STC y tráfico quedan montados con `config.permiso` en cada ruta.
- Pasa REQ-RED-006 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-06, T1-83), con al menos un test que lo nombra en el título.
- Deja REQ-STC-002 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-85.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2 y §4
- [plan/requisitos/STC.md](../requisitos/STC.md)
- `apps/api/src/composicion.ts` (T1-60)

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por la sesión de revisión el 2026-11-28: depende también de T1-92 y T1-93 (seguimientos de las PR #74 y #70), para montar tráfico y el control del arranque sobre lo corregido.
