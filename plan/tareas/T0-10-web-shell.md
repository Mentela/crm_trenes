---
id: T0-10
titulo: Web: shell, design system Impeccable y e2e
etapa: 0
modulo: apps/web
estado: lista
depende: [T0-01]
requisitos: []
requiere_humano: false
---

## Objetivo

App `apps/web` con React + Vite + TanStack Router y Query. Contexto de diseño con la skill `impeccable` (`apps/web/PRODUCT.md` y `apps/web/DESIGN.md`), partiendo de la identidad de la demo (previ, estilo «Informe de gestión», Geist, tema oscuro opcional). Tokens en `src/estilo/tokens.css`, layout con navegación por módulo, componentes base (botón, campo, tabla, estado vacío, error, cargando, reloj de plazo). Playwright configurado con smoke a 375 y 1280 px y axe.

## Criterio de aceptación

- `pnpm --filter @crm/web dev` levanta la shell
- Ningún componente usa colores o tamaños fuera de los tokens (lo verifica un test)
- Smoke e2e a 375 y 1280 px sin violaciones de axe
- Componentes base con sus estados (cargando, vacío, error) y foco visible
- Pasa `impeccable` en modo crítica sin hallazgos graves

## Fuentes

- docs/adr/0005
- C:/Users/loren/Proyectos/demo_trenes/web/PRODUCT.md, C:/Users/loren/Proyectos/demo_trenes/web/DESIGN.md, C:/Users/loren/Proyectos/demo_trenes/web/src/estilos.css y C:/Users/loren/Proyectos/demo_trenes/web/public/marca
- Skills `impeccable`, `/delta4c-dev:ui` y `/delta4c-dev:e2e`

## Notas

- (sin notas)
