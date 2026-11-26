---
id: T1-38
titulo: Sucesos: pantalla del tablero de relojes
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-34, T1-35]
requisitos: []
requiere_humano: false
---

## Objetivo

Tablero de sucesos abiertos con sus relojes, indicadores, recurrencia y exposición de referencia, migrado de la demo sobre `@crm/ui`.

## Criterio de aceptación

- Usa los componentes, tokens y el cliente `pedir` de `@crm/ui` (nunca `apps/web`); se diseña y pule con la skill `impeccable` y `/delta4c-dev:ui`, con `apps/web/PRODUCT.md` y `apps/web/DESIGN.md` como contexto.
- Tests de componentes (`// @vitest-environment jsdom`) que cubren cargando, vacío, error y éxito, el recorrido con teclado y los roles y nombres ARIA; funciona a 375 y 1280 px.
- Exporta sus páginas como descriptores (`DescriptorDePagina`: ruta, tramo del breadcrumb, ancho, permiso y componente diferido) desde `src/web/index.ts`. Montarlas en `apps/web` y el e2e son otra tarea.
- El estado de cada reloj no depende solo del color (texto e ícono) y se actualiza sin recargar.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- C:/Users/loren/Proyectos/demo_trenes/web/src/paginas/Tablero.tsx
- C:/Users/loren/Proyectos/demo_trenes/web/src/componentes/Reloj.tsx
- C:/Users/loren/Proyectos/demo_trenes/web/src/componentes/Alertas.tsx

## Notas

- Creada por T0-30 (planificación de la etapa 1).
