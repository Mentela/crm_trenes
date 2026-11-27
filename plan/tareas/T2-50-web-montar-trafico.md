---
id: T2-50
titulo: Web: montar las páginas de tráfico y e2e de la vista de la operación
etapa: 2
modulo: apps/web
estado: lista
depende: [T2-29, T2-48]
requisitos: []
requiere_humano: false
---

## Objetivo

Montar en `apps/web/src/modulos.ts` las páginas de tráfico (ADR 0010) con su slug del catálogo, `trafico`.

## Criterio de aceptación

- Suma tráfico a `MODULOS_CON_PANTALLAS`; sus páginas quedan bajo `/modulos/trafico` con migas, ancho y la guarda de escritura.
- e2e con Playwright a 375 y 1280 px, con axe: abrir la vista de la operación de una línea, ver un tren con su AUV y su atraso, filtrar el programa del día por ramal y abrir el registro de AUV.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- Skill `/delta4c-dev:e2e`

## Notas

- Creada por T0-31 (planificación de la etapa 2).
