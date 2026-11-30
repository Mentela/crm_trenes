---
id: T2-38
titulo: Acceso: pantallas de solicitudes, asignación con puntaje y fiscalización de operadores
etapa: 2
modulo: modulos/acceso
estado: lista
depende: [T2-14, T2-17]
requisitos: []
requiere_humano: false
---

## Objetivo

Las pantallas del acceso abierto: la solicitud del operador con sus faltantes, la asignación con el puntaje por factor y su fundamento, y la fiscalización de cada operador con sus vencimientos.

## Criterio de aceptación

- Primera pantalla del módulo: crea `src/web` con un `tsconfig` con DOM, `jsx` y `declare module "*.css"`, y suma React, React DOM y TanStack Query como `peerDependencies`, como `plataforma/ui` (`docs/arquitectura.md`, T0-38).
- Usa los componentes, tokens y el cliente `pedir` de `@crm/ui` (nunca `apps/web`); se diseña y pule con la skill `impeccable` y `/delta4c-dev:ui`, con `apps/web/PRODUCT.md` y `apps/web/DESIGN.md` como contexto; funciona a 375 y 1280 px.
- Tests de componentes (`// @vitest-environment jsdom`) que cubren cargando (con `Esqueleto`), vacío, error, sin permiso y éxito, el recorrido con teclado y los roles y nombres ARIA; toda acción de escritura va dentro de `<Escritura>` (la CNRT no la ve).
- Exporta sus páginas con `definirPaginas` desde `src/web/index.ts` (ruta relativa al módulo, miga, ancho, permiso y componente diferido). Montarlas en `apps/web` (slug `acceso-abierto`) y el e2e a 375 y 1280 px con axe son T2-51. Las rutas que alimentan las pantallas, si faltan, son parte de esta tarea, con `config.permiso` y filtro por alcance en SQL.
- El operador carga y sigue sus solicitudes con la lista de faltantes; el concesionario ve la asignación con el puntaje por factor, la versión de criterios aplicada y el fundamento obligatorio cuando corresponde.
- La fiscalización muestra por operador las condiciones con su vencimiento y el estado apto o no apto, con el motivo.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
