---
id: T2-29
titulo: Tráfico: pantallas de la vista de la operación, del programa del día y del registro de vías libres
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-28]
requisitos: []
requiere_humano: false
---

## Objetivo

Las pantallas del centro de control: la vista de la operación (trenes, AUV, bloqueos, afectaciones y patios sobre la tira del ramal), el programa del día y el registro de AUV con sus incompatibilidades.

## Criterio de aceptación

- Primera pantalla del módulo: crea `src/web` con un `tsconfig` con DOM, `jsx` y `declare module "*.css"`, y suma React, React DOM y TanStack Query como `peerDependencies`, como `plataforma/ui` (`docs/arquitectura.md`, T0-38).
- Usa los componentes, tokens y el cliente `pedir` de `@crm/ui` (nunca `apps/web`); se diseña y pule con la skill `impeccable` y `/delta4c-dev:ui`, con `apps/web/PRODUCT.md` y `apps/web/DESIGN.md` como contexto; funciona a 375 y 1280 px.
- Tests de componentes (`// @vitest-environment jsdom`) que cubren cargando (con `Esqueleto`), vacío, error, sin permiso y éxito, el recorrido con teclado y los roles y nombres ARIA; toda acción de escritura va dentro de `<Escritura>` (la CNRT no la ve).
- Exporta sus páginas con `definirPaginas` desde `src/web/index.ts` (ruta relativa al módulo, miga, ancho, permiso y componente diferido). Montarlas en `apps/web` (slug `trafico`) y el e2e a 375 y 1280 px con axe son T2-50. Las rutas que alimentan las pantallas, si faltan, son parte de esta tarea, con `config.permiso` y filtro por alcance en SQL.
- La vista de la operación muestra cada tren con posición, estado, atraso y AUV vigente sobre la tira del ramal, con alternativa en tabla; los excesos, los trenes en alerta o emergencia y los bloqueos se distinguen sin depender solo del color.
- El programa del día y el registro de AUV se filtran por línea y ramal con el alcance elegido; una AUV incompatible o no válida se ve con su motivo.
- **La hora de la toma de posesión:** quien pide o confirma un cambio ve antes cuántos trenes y hechos cambian de lado. A un operador, lo que no puede ver le dice «no se muestra», no «no hay». La ayuda del respaldo dice: solo el documento, lo leen también los operadores.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada el 2026-12-30 por [T2-107](T2-107-plan-seguimientos-de-las-pr-642-a-649.md): suma la pantalla de la hora de la toma, que ninguna tarea nombraba (revisión de la PR #646).
