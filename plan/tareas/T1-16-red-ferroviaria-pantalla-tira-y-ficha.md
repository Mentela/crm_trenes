---
id: T1-16
titulo: Red ferroviaria: pantallas de la tira del ramal y de la ficha de ubicación
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-15]
requisitos: []
requiere_humano: false
---

## Objetivo

Primera pantalla del módulo: la tira del ramal (tramos, situación, PaN, OdA y estaciones a lo largo de los km) y la ficha de una ubicación, migradas de la demo y reescritas sobre `@crm/ui` y las rutas de T1-15.

## Criterio de aceptación

- Usa los componentes, tokens y el cliente `pedir` de `@crm/ui` (nunca `apps/web`); se diseña y pule con la skill `impeccable` y `/delta4c-dev:ui`, con `apps/web/PRODUCT.md` y `apps/web/DESIGN.md` como contexto.
- Tests de componentes (`// @vitest-environment jsdom`) que cubren cargando, vacío, error y éxito, el recorrido con teclado y los roles y nombres ARIA; funciona a 375 y 1280 px.
- Exporta sus páginas como descriptores (`DescriptorDePagina`: ruta, tramo del breadcrumb, ancho, permiso y componente diferido) desde `src/web/index.ts`. Montarlas en `apps/web` y el e2e son otra tarea.
- La tira muestra el ramal a una fecha elegida y al tocar un km abre la ficha de esa ubicación; un ramal descendente se dibuja en su sentido.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- C:/Users/loren/Proyectos/demo_trenes/web/src/componentes/TiraRamal.tsx
- C:/Users/loren/Proyectos/demo_trenes/domain/km.ts
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/red.ts

## Notas

- Creada por T0-30 (planificación de la etapa 1).
