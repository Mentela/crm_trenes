---
id: T1-156
titulo: UI: el reloj de plazo acepta el inicio del aviso para que coincida con el estado que calcula el módulo
etapa: 1
modulo: plataforma/ui
estado: lista
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Cerrar lo que encontró la revisión de la PR #163 (tablero de sucesos). `RelojDePlazo` (`plataforma/ui/src/componentes/RelojDePlazo.tsx`) calcula «por vencer» con `estadoDePlazo` (`plataforma/ui/src/logica/plazo.ts`) como una fracción fija del plazo (`FRACCION_POR_VENCER`), mientras que el tablero de sucesos usa el `avisoDesde` que da la API para su insignia (`estadoDelReloj`, `modulos/sucesos/src/web/tablero.ts`). Un mismo reloj puede salir «por vencer» en la insignia y «corriendo» en la cinta, o al revés.

## Criterio de aceptación

- `RelojDePlazo` acepta una prop opcional `avisoDesde?: Date`: si viene, el estado `por-vencer` empieza en ese instante (y no en la fracción fija); si no viene, el comportamiento es el de hoy. `estadoDePlazo` acepta el mismo dato opcional en `Plazo`. Alternativa equivalente, si queda más simple: una prop `estado` externa que manda sobre el calculado; se elige una y se escribe en Notas por qué.
- Un `avisoDesde` anterior a `inicio` o posterior a `vence` se acota al plazo (no rompe el componente) y queda probado.
- La cifra, la leyenda y la clase `reloj--por-vencer` cambian juntas: nunca una cinta «por vencer» con un texto de otro estado.
- Tests (`plataforma/ui`, entorno jsdom por comentario): con `avisoDesde` el estado cambia en ese instante exacto y no antes; sin `avisoDesde`, los tests actuales siguen igual; `avisoDesde` fuera del plazo se acota.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #163 (T1-38, tablero de sucesos), 2026-12-01.
- DESIGN.md (relojes de plazo: el estado se lee en palabras y coincide con la cinta).

## Notas

- Creada por T1-150 (2026-12-01). No había otra tarea de `plataforma/ui` sobre el estado de `RelojDePlazo`. El tablero la usa en T1-153.
