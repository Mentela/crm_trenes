---
id: T1-17
titulo: Red ferroviaria: pantallas del mapa de la red y del informe de carga
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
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

### Plan (T1-17)

1. Ruta `GET /red/capa?fecha&linea` (no existía por HTTP): `capaDelUsuario` en `aplicacion/lecturas.ts` con el alcance en la consulta (filtro opcional `ramales` en `capaDeLaConcesion`), esquema OpenAPI y tests de integración contra la base (REQ-RED-024).
2. Lógica pura de las pantallas: `web/mapa.ts` (capa → filas de la tabla, descripción en palabras, proyección a SVG) y `web/carga.ts` (motivos, totales impresos contra calculados, huecos, resumen de lo que falta relevar), con tests.
3. Pantallas con `@crm/ui`: `/mapa` (Mapa.tsx + DibujoDelMapa.tsx diferido), `/carga` (Carga.tsx) y `/carga/$importacionId` (InformeDeImportacion.tsx); descriptores en `web/index.ts`.
4. Tests de componentes (jsdom): cargando, vacío, error con reintento, éxito, teclado y roles/nombres ARIA.

### Qué se hizo

- **API**: `GET /red/capa` devuelve la capa en GeoJSON WGS 84 solo con los ramales que el usuario ve (línea ajena → 404, fecha inválida → 400, sin token 401, sin rol 403). Se sumó `/red/capa` a la lista del test de OpenAPI.
- **Mapa de la red** (`/modulos/red/mapa`): la capa de la línea y el ramal elegidos en la barra de alcance, a una fecha. El dibujo es un SVG propio (proyección equirectangular, norte arriba, sin mapa de fondo): verde continuo si el tramo opera, rojo cortado si no; cada tramo es un enlace a la ficha de su km medio. Alternativa accesible: tabla con ramal, km, estado, longitud sobre el eje (o por qué no tiene geometría) y enlace a la ficha. El dibujo se carga con `lazy` dentro de un límite de errores: si no llega o falla, la tabla y la página siguen; si la capa no llega, el error queda en su panel con reintento.
- **Informe de carga** (`/modulos/red/carga`): importaciones paginadas con sus cifras y enlace al informe; «Para relevar» a una fecha (km sin capa, sin jurisdicción, sin zona, superestructura sin dato, PaN y OdA con datos sin relevar) con el detalle de cada lugar en un `<details>`.
- **Informe de una importación** (`/modulos/red/carga/$importacionId`): cifras, totales impresos contra calculados (cierra / no cierra), filas rechazadas y observadas con su texto original y filtro por estado (radios), y huecos entre tramos.
- Requisitos citados en los tests: REQ-RED-004, 005, 008, 024 y 033 (ya estaban `hecho`; no cambia ningún `Estado:`).

### Decisiones y pendientes

- ADR 0005 elige MapLibre GL para los mapas. Acá no se sumó la dependencia: hubiera cambiado el `pnpm-lock.yaml` de la raíz (fuera del alcance de la tarea) y la capa tiene pocas decenas de tramos. El dibujo SVG es un esquema; el mapa con fondo y miles de PaN sobre MapLibre queda para otra tarea.
- La calibración contra el anexo 2 (`/red/relevar/calibracion`, pide un umbral) no se muestra todavía en «Para relevar».
- Si falla la carga del archivo del dibujo, «Reintentar» del límite vuelve a pintar pero `lazy` guarda el rechazo: hace falta recargar la página. Recrear el `lazy` al reintentar queda como mejora.
- Montar estas páginas en `apps/web` y su e2e a 375 y 1280 px son de la tarea de montaje (ADR 0010); acá no se tocó `apps/web`.
- La revisión se hizo sin subagentes (la sesión no tiene herramienta para lanzarlos), siguiendo los criterios de `revisor-codigo`, `revisor-seguridad` y `revisor-ui`; se corrigió el foco de los tramos del dibujo (halo de `--accion` en vez de `--accion-suave`, que no contrastaba).
