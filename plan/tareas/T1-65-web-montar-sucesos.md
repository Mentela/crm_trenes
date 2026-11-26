---
id: T1-65
titulo: Web: montar las páginas de sucesos y e2e del aviso nuevo
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-26, T1-60]
requisitos: []
requiere_humano: false
---

## Objetivo

Montar las páginas de sucesos apenas existe su primera pantalla (ADR 0010), con el e2e del alta de un aviso.

## Criterio de aceptación

- e2e a 375 y 1280 px con axe: cargar un aviso con los datos mínimos, ver los faltantes y guardarlo; un rol sin permiso de escritura no ve la acción.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- Skill `/delta4c-dev:e2e`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
