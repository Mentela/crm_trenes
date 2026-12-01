---
id: T1-66
titulo: Web: e2e del journey de sucesos, del aviso a la normalización, el expediente, el tablero y el parte
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-37, T1-38, T1-39, T1-40, T1-65]
requisitos: []
requiere_humano: false
---

## Objetivo

Ampliar el e2e de sucesos con el resto de sus pantallas, ya montadas por el descriptor del módulo.

## Criterio de aceptación

- e2e a 375 y 1280 px con axe: aviso → detalle → inicio de trabajos y normalización → expediente con documentos y evidencias → tablero con sus relojes → parte del día.
- Monta las páginas de sucesos completas: `apps/web/src/modulos.ts` importa `paginasDelModulo` de `@crm/sucesos/web` en lugar de `paginas` (que hoy solo tiene `/nuevo`, así que el detalle `/$id` de T1-37 y las páginas que sumen T1-38, T1-39 y T1-40 quedan fuera), y el test `apps/web/src/modulos.test.tsx` («monta las páginas de sucesos bajo /modulos/sucesos…») fija el inventario nuevo (ruta, miga, ancho y permiso de cada página) y compara con `paginasDelModulo`.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- Skill `/delta4c-dev:e2e`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ampliada por T1-139 (2026-11-30): el criterio de montar `paginasDelModulo` sale de la revisión de la PR #161 (T1-37).
