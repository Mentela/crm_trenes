---
id: T1-16
titulo: Red ferroviaria: pantallas de la tira del ramal y de la ficha de ubicación
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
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
- Plan (T1-16): modelo puro (`src/web/modelo.ts`: extensión y sentido del ramal, posición por km, marcas, textos, km escrito a mano, dirección de la ficha) con su test; cliente (`api.ts`) sobre `pedir` y las rutas de T1-15; ficha (`Ficha.tsx`), página de la ficha (`PaginaDeFicha.tsx`) y tira (`Tira.tsx`), cada una con su test de componente escrito antes; descriptores en `index.ts`; estilos con tokens en `red.css`.
- Hecho: dos páginas de lectura. `/` es la tira del ramal a una fecha (por omisión hoy, hora argentina): selector de ramal agrupado por línea (filtrado por la línea de la barra de alcance; el ramal de la barra queda elegido), leyenda de situaciones y marcas, dibujo con los tramos en su lugar por km en el sentido del ramal (descendente de mayor a menor) y un botón por tramo (con el puntero abre la ficha del km tocado; con el teclado, la del km medio), campo para escribir un km y tabla con lo que hay a lo largo del ramal (estaciones, PaN y OdA, con un botón por fila). La ficha se abre en un panel que recibe el foco y enlaza a `/ficha/$fecha/$ramal/$km`, que muestra tramo y origen, situación, responsables, clase, velocidad, carga por eje, jurisdicción, zona y lo que hay a menos de 1 km.
- Datos sin ruta nueva: la tira usa `GET /red/tramos` (todas las páginas), una `GET /red/ficha` desde el medio del ramal con un radio que lo cubre (estaciones, PaN y OdA) y una `GET /red/ficha` de radio 0 por tramo para su situación. Son N+2 pedidos en paralelo; si los ramales largos con muchos tramos lo hacen lento, conviene una ruta `/red/tira` (tarea aparte).
- Hallazgo: la web no puede importar valores de `../dominio/` (arrastran `@crm/nucleo`, que importa `node:crypto` y rompe la página en Vite; los tests en jsdom no lo ven). `leerKm` y `esFecha` repiten las reglas de `normalizarKm` y `esFechaCivil`, y `modelo.test.ts` comprueba que den lo mismo; `limites.test.ts` falla si una pantalla importa valores de fuera de `@crm/ui`, React, TanStack Query o su carpeta.
- Se sumaron `@testing-library/react`, `@testing-library/user-event` y `jsdom` a las devDependencies del módulo (mismas versiones que bienes), lo que toca `pnpm-lock.yaml`.
- Verificación: `pnpm verificar` en verde (265 archivos, 2449 tests) contra `crm_t1_16`; `pnpm --filter @crm/web e2e` en verde (122). Las pantallas se revisaron en Chromium a 375 y 1280 px con un banco temporal (sin scroll horizontal ni errores de consola; el clic sobre la pista abre el km tocado). Montarlas en `apps/web` y su e2e son otra tarea.
- La revisión con subagentes no se pudo correr (no hay herramienta de subagentes en esta sesión): se hizo una revisión propia con los criterios de revisor-codigo, revisor-seguridad y revisor-ui. Conviene una revisión independiente en la PR.
- Las rutas de la demo (`C:/Users/loren/...`) no están en este entorno: la tira se rehízo desde el dominio y las rutas de T1-15.
