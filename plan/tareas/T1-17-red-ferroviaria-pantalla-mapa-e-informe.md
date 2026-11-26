---
id: T1-17
titulo: Red ferroviaria: pantallas del mapa de la red y del informe de carga
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-16]
requisitos: []
requiere_humano: false
---

## Objetivo

Mapa de la capa de la concesión con el estado de cada tramo y pantalla del informe de carga (filas rechazadas u observadas, totales impresos contra calculados y listados para relevar).

## Criterio de aceptación

- Usa los componentes, tokens y el cliente `pedir` de `@crm/ui` (nunca `apps/web`); se diseña y pule con la skill `impeccable` y `/delta4c-dev:ui`, con `apps/web/PRODUCT.md` y `apps/web/DESIGN.md` como contexto.
- Tests de componentes (`// @vitest-environment jsdom`) que cubren cargando, vacío, error y éxito, el recorrido con teclado y los roles y nombres ARIA; funciona a 375 y 1280 px.
- Exporta sus páginas como descriptores (`DescriptorDePagina`: ruta, tramo del breadcrumb, ancho, permiso y componente diferido) desde `src/web/index.ts`. Montarlas en `apps/web` y el e2e son otra tarea.
- El mapa tiene una alternativa accesible en tabla (tramos con su estado y km) y no bloquea la página si no carga la capa.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- C:/Users/loren/Proyectos/demo_trenes/web/src/paginas/Mapa.tsx
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/red.ts

## Notas

- Creada por T0-30 (planificación de la etapa 1).
