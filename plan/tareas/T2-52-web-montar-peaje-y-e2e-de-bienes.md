---
id: T2-52
titulo: Web: montar las páginas de peaje y ampliar el e2e de bienes
etapa: 2
modulo: apps/web
estado: lista
depende: [T2-41, T2-47, T2-48, T2-51]
requisitos: []
requiere_humano: false
---

## Objetivo

Montar en `apps/web/src/modulos.ts` las páginas de peaje (slug `peaje`) y ampliar el e2e de bienes (T1-67) a las pantallas nuevas de T2-47.

## Criterio de aceptación

- Suma peaje a `MODULOS_CON_PANTALLAS`; sus páginas quedan bajo `/modulos/peaje`.
- e2e con Playwright a 375 y 1280 px, con axe: ver el tarifario de un convenio y la liquidación de un mes con la conciliación; en bienes, registrar un movimiento y ver una ocupación con su reloj.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- Skill `/delta4c-dev:e2e`

## Notas

- Creada por T0-31 (planificación de la etapa 2).
