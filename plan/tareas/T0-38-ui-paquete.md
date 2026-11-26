---
id: T0-38
titulo: UI: paquete @crm/ui con el design system y el cliente que comparten las pantallas
etapa: 0
modulo: plataforma/ui
estado: lista
depende: [T0-35, T0-37, T0-19]
requisitos: []
requiere_humano: false
---

## Objetivo

Crear `plataforma/ui` (`@crm/ui`) según el [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md), para que las pantallas de los módulos (`modulos/<m>/src/web`) usen el mismo design system que el shell sin importar `apps/web`.

## Criterio de aceptación

- `plataforma/ui` con `package.json` (`@crm/ui`, export de `src/index.ts`, script `typecheck`), `SPEC.md` y sin esquema de base.
- Copia (sin borrar todavía de `apps/web`) de: `estilo/` (tokens, base y reglas con sus tests), los componentes genéricos de `apps/web/src/componentes` y los genéricos que sumaron T0-32 a T0-35 (esqueletos, toasts), la lógica pura de presentación (`logica/hora`, `logica/plazo`), el cliente HTTP con el token solo al mismo origen (T0-37), y el contexto de sesión de lectura y la guarda de escritura (sin `oidc-client-ts`).
- El contexto de alcance (línea › ramal, T0-33) como contexto de lectura exportado.
- Un descriptor de página tipado (`DescriptorDePagina`: ruta, tramo del breadcrumb, ancho, permiso y componente diferido) que exportan los módulos y monta `apps/web`.
- Los tests viajan con lo copiado (con `// @vitest-environment jsdom` donde haga falta) y la cobertura por archivo se cumple en el paquete nuevo.
- `@crm/ui` no importa `apps/*`, `modulos/*` ni `oidc-client-ts` (`pnpm limites` en verde).

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md); `apps/web/DESIGN.md` y `apps/web/PRODUCT.md`.

## Notas

- Creada por la sesión principal el 2026-11-26 a partir de la revisión de la planificación de la etapa 1 (PR #32).
- Solo crea el paquete: pasar `apps/web` a usarlo y borrar las copias es T0-39.
