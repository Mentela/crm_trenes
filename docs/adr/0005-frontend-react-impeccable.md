# 0005. Frontend React + Vite con diseño Impeccable

Estado: Aceptada · Fecha: 2026-11-26 · Decide: Lorenzo

## Contexto

Pantallas densas de operación (tablero de relojes, mapa con miles de pasos a nivel, formularios largos), uso en campo sin conexión y un portal público alcanzado probablemente por la Ley 26.653 (WCAG). La demo usó React + Leaflet con el estilo «Informe de gestión» de previ.

## Decisión

- React con Vite, TanStack Router y TanStack Query; MapLibre GL para mapas (Leaflet se vuelve lento con miles de elementos).
- PWA instalable para cuadrillas y conductores, con cola de escritura sin conexión.
- **Diseño con la skill `impeccable`**: el contexto de diseño (`apps/web/PRODUCT.md` y `apps/web/DESIGN.md`) se arma con `impeccable` y todas las pantallas se construyen y se pulen con ella, junto con el estándar `/delta4c-dev:ui` (estados, WCAG 2.2 AA, responsive). La identidad parte del estilo de la demo (`demo_trenes/web/DESIGN.md`).
- Los tokens viven en `apps/web/src/estilo/tokens.css`; ningún componente usa colores ni tamaños sueltos.

## Consecuencias

- Toda pantalla nueva pasa por `revisor-ui` y por Playwright a 375 y 1280 px.
- Cuándo revisar: si la PWA no alcanza para el trabajo sin conexión de campo.
