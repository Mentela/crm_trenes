---
id: T2-83
titulo: API: montar boletines y STC con el adaptador del sistema conectado e inyectar ConsultasDeRed
etapa: 2
modulo: apps/api
estado: lista
depende: [T2-48, T2-61, T2-62, T2-72]
requisitos: []
requiere_humano: true
---

## Objetivo

Montar el plugin de boletines e inyectar en STC el adaptador que corresponde al sistema conectado de cada línea (T1-81: hoy el simulador de T2-61) y el puerto de red. Todo lo de STC y boletines lo aprueba una persona.

## Criterio de aceptación

- `composicion.ts` elige el adaptador del STC según la configuración del sistema conectado de la línea; el arranque en producción sigue fallando con simulador o licencia vencida (T1-84); boletines y STC reciben `crearConsultasDeRed()`.
- Test de arranque: los plugins quedan registrados bajo su prefijo, toda ruta declara `config.permiso`, el OpenAPI las incluye y ningún módulo importa el adaptador de STC (revisión de imports).

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2
- `plan/tareas/T1-84-api-asignaciones-y-montaje-stc-trafico.md`

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada en la revisión de la PR #53 (2026-11-27): agrega T2-62 a depende, porque inyecta el adaptador del STC en el módulo cuya recepción y estado del enlace crea T2-62.
