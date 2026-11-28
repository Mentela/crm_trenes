---
id: T2-41
titulo: Peaje: pantallas del tarifario de los convenios y de la liquidación mensual
etapa: 2
modulo: modulos/peaje
estado: lista
depende: [T2-36]
requisitos: []
requiere_humano: false
---

## Objetivo

Las pantallas de peaje: el tarifario de cada convenio con sus versiones, criterios y tope, y la liquidación mensual con la conciliación y el camino de cada renglón a su fundamento.

## Criterio de aceptación

- Primera pantalla del módulo: crea `src/web` con un `tsconfig` con DOM, `jsx` y `declare module "*.css"`, y suma React, React DOM y TanStack Query como `peerDependencies`, como `plataforma/ui` (`docs/arquitectura.md`, T0-38).
- Usa los componentes, tokens y el cliente `pedir` de `@crm/ui` (nunca `apps/web`); se diseña y pule con la skill `impeccable` y `/delta4c-dev:ui`, con `apps/web/PRODUCT.md` y `apps/web/DESIGN.md` como contexto; funciona a 375 y 1280 px.
- Tests de componentes (`// @vitest-environment jsdom`) que cubren cargando (con `Esqueleto`), vacío, error, sin permiso y éxito, el recorrido con teclado y los roles y nombres ARIA; toda acción de escritura va dentro de `<Escritura>` (la CNRT no la ve).
- Exporta sus páginas con `definirPaginas` desde `src/web/index.ts` (ruta relativa al módulo, miga, ancho, permiso y componente diferido). Montarlas en `apps/web` (slug `peaje`) y el e2e a 375 y 1280 px con axe son T2-52. Las rutas que alimentan las pantallas, si faltan, son parte de esta tarea, con `config.permiso` y filtro por alcance en SQL.
- El tarifario muestra cada versión de precio con su vigencia, sus criterios y el peaje máximo que la topea; un precio rechazado explica la causa.
- La liquidación muestra por convenio los renglones, la conciliación con lo circulado con su signo y, desde cada renglón, el camino al convenio, el precio, el plan y lo circulado.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
