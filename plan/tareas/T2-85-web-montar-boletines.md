---
id: T2-85
titulo: Web: montar las páginas de boletines y e2e de la emisión y anulación de un boletín de vía
etapa: 2
modulo: apps/web
estado: lista
depende: [T2-52, T2-82, T2-83]
requisitos: []
requiere_humano: true
---

## Objetivo

Montar en `apps/web/src/modulos.ts` las páginas de boletines (ADR 0010) con su slug del catálogo, `boletines`.

## Criterio de aceptación

- Suma boletines a `MODULOS_CON_PANTALLAS`; sus páginas quedan bajo `/modulos/boletines`.
- e2e con Playwright a 375 y 1280 px, con axe: el Operador de Control emite un BV con un renglón A, ve el error de un km fuera del ramal, lo corrige, lo emite, lo ve vigente y lo anula; la CNRT lo ve sin acciones de escritura.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- Skill `/delta4c-dev:e2e`

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
