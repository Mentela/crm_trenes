---
id: T2-82
titulo: Boletines: pantallas de emisión de boletines de vía, vigentes y novedades
etapa: 2
modulo: modulos/boletines
estado: lista
depende: [T2-71, T2-74]
requisitos: []
requiere_humano: true
---

## Objetivo

Las pantallas del Operador de Control: emisión de un BV con los formularios A y B y sus validaciones, anulación con la fórmula generada, vigentes por ramal y hora, y boletines de novedades con su distribución.

## Criterio de aceptación

- Primera pantalla del módulo: crea `src/web` con un `tsconfig` con DOM, `jsx` y `declare module "*.css"`, y suma React, React DOM y TanStack Query como `peerDependencies`, como `plataforma/ui` (`docs/arquitectura.md`, T0-38).
- Usa los componentes, tokens y el cliente `pedir` de `@crm/ui` (nunca `apps/web`); se diseña y pule con la skill `impeccable` y `/delta4c-dev:ui`, con `apps/web/PRODUCT.md` y `apps/web/DESIGN.md` como contexto; funciona a 375 y 1280 px.
- Tests de componentes (`// @vitest-environment jsdom`) que cubren cargando (con `Esqueleto`), vacío, error, sin permiso y éxito, el recorrido con teclado y los roles y nombres ARIA; toda acción de escritura va dentro de `<Escritura>` (la CNRT no la ve).
- Exporta sus páginas con `definirPaginas` desde `src/web/index.ts` (ruta relativa al módulo, miga, ancho, permiso y componente diferido). Montarlas en `apps/web` (slug `boletines`) y el e2e a 375 y 1280 px con axe son T2-85. Las rutas que alimentan las pantallas, si faltan, son parte de esta tarea, con `config.permiso` y filtro por alcance en SQL.
- La emisión de un BV muestra cada error de validación junto al campo (km fuera del ramal, velocidad fuera de rango, falta de contacto) y el número asignado al emitir; la anulación muestra la fórmula antes de confirmar.
- Los vigentes se consultan por ramal, tramo y hora, con lo anulado marcado «ANULADA» en el historial; las novedades muestran destinatarios, entregas y estado hasta el cierre.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
