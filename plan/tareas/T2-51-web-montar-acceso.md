---
id: T2-51
titulo: Web: montar las páginas de acceso y e2e de la solicitud a la asignación
etapa: 2
modulo: apps/web
estado: lista
depende: [T2-38, T2-48, T2-50]
requisitos: []
requiere_humano: false
---

## Objetivo

Montar en `apps/web/src/modulos.ts` las páginas de acceso (ADR 0010) con su slug del catálogo, `acceso-abierto`.

## Criterio de aceptación

- Suma acceso a `MODULOS_CON_PANTALLAS`; sus páginas quedan bajo `/modulos/acceso-abierto`.
- e2e con Playwright a 375 y 1280 px, con axe: un operador carga una solicitud incompleta y ve los faltantes; el concesionario asigna con puntaje y fundamento; la CNRT ve la asignación sin acciones de escritura.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- Skill `/delta4c-dev:e2e`

## Notas

- Creada por T0-31 (planificación de la etapa 2).
