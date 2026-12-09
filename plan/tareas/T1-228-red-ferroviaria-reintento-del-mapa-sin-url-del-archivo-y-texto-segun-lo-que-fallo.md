---
id: T1-228
titulo: Red ferroviaria: el mapa no reintenta con el mismo import si no sabe el archivo y dice si falló la carga o el pintado
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-169]
requisitos: [REQ-RED-024]
requiere_humano: false
---

## Objetivo

Dos hallazgos bajos de la revisión de la PR #239 (T1-169), sesión del 2026-12-09, decididos por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Reintento del dibujo del mapa sin la URL del archivo»), sobre `modulos/red-ferroviaria/src/web/Mapa.tsx` tal como queda en `origin/tarea/T1-169` (`0819ffd`):

1. **El primer reintento sin URL es el que T1-169 llama inútil.** `LimiteDelDibujo` (líneas 84 a 121) ofrece «Reintentar» en el primer fallo aunque `urlParaReintentar` (`src/web/reintentoDelDibujo.ts`) devuelva `null`: con un error que no trae la URL del archivo (Safari: «Importing a module script failed.»), `reintentar` (líneas 93 a 96) pide un intento con `url: null` y `dibujoCargado` (líneas 56 a 61) vuelve a llamar a `import("./DibujoDelMapa.tsx")` con el mismo especificador. El criterio de T1-169 («Reintento real del dibujo del mapa») dice que eso devuelve la misma promesa fallida en el navegador, porque el mapa de módulos guarda el error. Recién el segundo fallo (línea 100: `this.urlNueva() === null && this.props.intento > 0`) ofrece recargar. El test que lo fija es «si el navegador no dice qué archivo falló y reintentar no lo trajo, ofrece recargar la página y lo dice» (`src/web/MapaReintento.test.tsx`, línea 139), que pasa por ese reintento inútil antes de ver «Recargar la página».
2. **«Recargar la página» también cuando el archivo sí llegó.** El límite atrapa tanto el fallo de la carga del `lazy` como un error al pintar `DibujoDelMapa` (comentario de las líneas 79 a 83). Si lo que falló fue el pintado, el error no trae URL, así que en el segundo fallo cae en la misma rama (línea 100) y dice «Volvimos a intentarlo y el navegador no trajo el archivo del dibujo» (línea 110), que es falso: el archivo llegó. Además, para un fallo de pintado recargar no cambia nada que un reintento no cambie.

## Criterio de aceptación

- **Nunca se reintenta con el mismo especificador.** Si el error de la carga no dice qué archivo falló, el primer fallo ya sigue el camino que T1-169 dejó para «sin URL nueva»: o pide el archivo con un especificador distinto que el empaquetador resuelva a un pedido nuevo (por ejemplo, la URL del chunk que conozca el código por el manifiesto o por `import.meta`, con `?reintento=n`, por `importarModulo`), o, si no se puede, ofrece «Recargar la página» desde el primer fallo, con el texto que lo explica. Lo que no puede pasar es un «Reintentar» que llame otra vez a `import("./DibujoDelMapa.tsx")` después de un fallo de carga. La tarea elige según lo que permita Vite y lo anota en Notas, con la prueba de que el especificador distinto llega a la red (si va por ese camino).
- **El texto distingue qué falló.** `LimiteDelDibujo` sabe si el módulo del dibujo llegó (por ejemplo, porque la promesa del `lazy` resolvió: se marca al resolver, no se deduce del texto del error):
  - si falló la carga, el texto dice que el navegador no trajo el archivo del dibujo, con la acción del punto anterior;
  - si el archivo llegó y falló el pintado, el texto dice que el mapa no se pudo dibujar (no que el archivo no llegó) y ofrece «Reintentar», que vuelve a pintar con el mismo módulo, sin pedir el archivo de nuevo ni ofrecer recargar por un archivo que no faltó. Si el pintado vuelve a fallar, lo dice y la tabla de tramos sigue (la acción la decide la tarea: reintentar otra vez o recargar, pero el texto no dice que faltó el archivo).
  - En los dos casos sigue la frase de que la tabla de tramos de abajo tiene los mismos datos (técnico 25.2.14.2; REQ-RED-024: la ubicación se lee igual sin el dibujo) y el aviso conserva `role="alert"`.
- **Tests de componente** (comentario `// @vitest-environment jsdom`, con REQ-RED-024 en el título, en `src/web/MapaReintento.test.tsx` o un archivo nuevo junto a él), con el mock de `./DibujoDelMapa.tsx` y de `./importarModulo.ts` que ya usa ese archivo:
  - con «Importing a module script failed.» en la primera carga, el primer reintento (o la recarga) no vuelve a pedir `./DibujoDelMapa.tsx` por el mismo especificador: el contador de pedidos del mock no sube por ese camino, y o bien se pidió una URL nueva por `importarModulo`, o bien el aviso ofrece «Recargar la página» sin «Reintentar» desde el primer fallo (con `window.location.reload` espiado);
  - un `DibujoDelMapa` que se carga bien y lanza al pintarse muestra un texto que no dice que el archivo no llegó, ofrece «Reintentar», y al reintentar con el pintado ya sano dibuja el mapa sin un pedido nuevo del archivo;
  - con un error que sí trae la URL del chunk, sigue el comportamiento de T1-169 (`?reintento=1`, `?reintento=2`).
- **Tests existentes que fijan el defecto.** Los de `MapaReintento.test.tsx` de las líneas 84 («si el archivo del dibujo no llegó, «Reintentar» lo vuelve a pedir y dibuja el mapa», con un error sin URL) y 139 (el reintento sin URL antes de recargar) describen el comportamiento que este hallazgo señala como inútil. No se editan para que pasen: si el cambio los contradice, la tarea explica en la PR por qué el test está mal (`CLAUDE.md`, «Reglas de la casa») y los reemplaza por asserts del comportamiento nuevo, no más débiles (siguen comprobando qué se pidió y qué ofrece el aviso). Los demás tests de T1-101 y T1-169 (`Mapa.test.tsx`, `MapaSinDibujo.test.tsx`, `reintentoDelDibujo.test.ts`) siguen pasando sin cambios.
- Pantalla: se hace con la skill `impeccable` y `/delta4c-dev:ui` (textos en español rioplatense, como los de hoy). Toca `src/web`: e2e de la pantalla del mapa en verde (`pnpm --filter @crm/web e2e`; el journey con `page.route` que falla una vez es de T1-170).
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #239 (T1-169), sesión del 2026-12-09: dos hallazgos bajos en `Mapa.tsx`, línea 100.
- Criterio de T1-169, «Reintento real del dibujo del mapa» (`plan/tareas/T1-169-…md`).
- REQ-RED-024; técnico 25.2.14.2; WCAG 2.2, 3.3.1 (identificación del error) y 4.1.3 (mensajes de estado); estándar de UI de Delta 4C (`/delta4c-dev:ui`).
- Verificado contra `origin/tarea/T1-169` (`0819ffd`): `modulos/red-ferroviaria/src/web/Mapa.tsx` (`dibujoCargado`, líneas 56 a 61; `LimiteDelDibujo`, líneas 84 a 121; la condición de la línea 100 y el texto de la línea 110), `src/web/reintentoDelDibujo.ts` (`urlParaReintentar`: `null` si el error no trae una URL de los orígenes del dibujo; su comentario nombra a Safari) y `src/web/MapaReintento.test.tsx` (líneas 84 y 139).

## Notas

- Creada por T1-226 (2026-12-09). Automática: es de `modulos/red-ferroviaria/src/web` (toca UI), sin datos, permisos ni textos con efecto legal. Depende de T1-169 (PR #239 abierta) porque corrige lo que esa PR agrega; se toma cuando T1-169 se integre.
- Precedente a tener en cuenta: T1-215 quedó humana porque cambiaba asserts de un test existente. Acá el cambio de los dos tests de T1-169 está pedido y acotado en el criterio (describen el defecto, los asserts nuevos no son más débiles), así que se deja automática por pedido de la revisión; si la revisión de su PR no lo acepta, pasa a `requiere_humano: true`.
