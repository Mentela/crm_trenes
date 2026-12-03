---
id: T1-38
titulo: Sucesos: pantalla del tablero de relojes
etapa: 1
modulo: modulos/sucesos
estado: hecha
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

### Plan (modo autónomo)

1. Modelo puro `src/web/tablero.ts` con sus tests: tipos de lo que devuelven `GET /api/sucesos/tablero`, `/escenarios-de-peaje`, `/indicadores` y `/:id/recurrencia` (T1-34 y T1-35); estado de cada reloj a la hora dada con la regla del servidor (`avisoDesde`, `vence`, `cumplidoEn`); orden de urgencia; resumen de la bajada; rutas con el alcance de la vista; período de 12 meses en hora oficial; textos de la exposición (UP, US$, escenario, norma, «no exigible») y de la recurrencia.
2. Tests de componentes de `TableroDeSucesos.tsx` (jsdom): cargando, error con reintento por teclado, 403 sin reintento, vacío con acción, éxito, estado del reloj con texto e ícono, actualización sin recargar (hora y relectura periódica), falla de una relectura, paginación, escenario de peaje, recurrencia, indicadores (y su error), alcance, recorrido con teclado y nombres ARIA.
3. La pantalla, sus estilos en `sucesos.css` (solo tokens) y el descriptor `/` («Tablero», completo, leer) en `src/web/index.ts`.

### Lo que se hizo

- `src/web/TableroDeSucesos.tsx`: encabezado con el resumen en la bajada (sucesos abiertos, relojes vencidos y por vencer, el alcance de la barra, «a la vista (hay más)» si quedan páginas) y el selector del escenario de peaje (REQ-SUC-036); panel «Sucesos abiertos» con cada suceso como renglón (enlace al detalle, estado, recurrencia, gravedad y ubicación por ramal y km) y sus relojes del más comprometido al cumplido, cada uno con su estado en una insignia con texto e ícono propio, el `RelojDePlazo` compacto de `@crm/ui` con su norma y la exposición de referencia de los vencidos; «Ver más sucesos» con el cursor; al costado, los indicadores de los últimos 12 meses por clase y gravedad (REQ-SUC-035) y la advertencia del anexo IV 3.
- Se actualiza sin recargar: la hora corre cada 30 s (`useAhora`) y el estado de cada reloj se recalcula en el navegador; el tablero se vuelve a leer cada minuto (`refetchInterval`). Si una relectura falla, se conserva lo último leído y se avisa en la bajada.
- `src/web/index.ts` declara la página `/` en `paginasDelModulo`; `paginas` (lo que monta hoy `apps/web`) no cambia: montarla y el e2e son otra tarea (lo dice el criterio de aceptación y el ADR 0010). Por eso no hay e2e de Playwright acá; se verificó renderizando la pantalla con datos falsos en un Vite temporal (fuera del commit) a 375 y 1280 px: sin desborde horizontal.
- Patrón nuevo anotado en `docs/arquitectura.md` (pantalla que se actualiza sola).
- La tarea no tiene requisitos propios (`requisitos: []`); los tests citan REQ-SUC-034, 035 y 036, que ya estaban `hecho`.
- Revisión: no había herramienta de subagentes en la sesión, así que la revisión de código, seguridad y UI la hizo el mismo agente con los roles de `delta4c-dev`. Hallazgos corregidos: una relectura periódica fallida tapaba el tablero con el error; la bajada contaba solo la página cargada sin aclararlo; el texto del vacío decía «relojes corriendo» cuando el tablero lista todo suceso abierto.

### Notas para quien siga

- Las fuentes de la demo (`C:/Users/loren/Proyectos/demo_trenes/...`) no están en este entorno: la pantalla se armó con las rutas de T1-34 y T1-35, `apps/web/DESIGN.md` y el detalle del suceso (T1-37) como referencia.
- La skill `impeccable` no estaba disponible: se aplicaron los criterios de `/delta4c-dev:ui` y de `DESIGN.md`.
- La recurrencia se pide por suceso (`GET /api/sucesos/:id/recurrencia`, una por renglón, cacheada 10 min). Si el tablero crece, convendría que la ruta del tablero la traiga junto (tarea del mismo módulo).
- El `RelojDePlazo` compacto de `@crm/ui` recorta la norma larga con puntos suspensivos; mostrarla entera en el renglón compacto sería un cambio de `plataforma/ui` (otra tarea).
- Para montarla, `apps/web` pasa a importar la página `/` de `paginasDelModulo` (hoy `/modulos/sucesos` muestra la ficha con el enlace al aviso).
