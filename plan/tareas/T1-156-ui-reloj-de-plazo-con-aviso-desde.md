---
id: T1-156
titulo: UI: el reloj de plazo acepta el inicio del aviso para que coincida con el estado que calcula el módulo
etapa: 1
modulo: plataforma/ui
estado: hecha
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
- Hecho (2026-12-01). Se eligió la prop opcional `avisoDesde?: Date | null` (en `RelojDePlazo` y en `Plazo` de `estadoDePlazo`) y no un `estado` externo: con el instante de aviso la cinta, la cifra, la leyenda y la clase salen de un solo cálculo (`estadoDePlazo`), así que no pueden contradecirse, y el reloj sigue pasando solo a «por vencer» cuando corre con `useAhora`; un `estado` externo quedaría congelado entre refrescos del tablero y permitiría combinar una cifra «vencido hace» con una cinta de otro estado.
- Regla: si viene `avisoDesde`, el reloj está «por vencer» desde ese instante exacto (`ahora >= avisoDesde`, igual que `estadoDelReloj` del tablero); se acota a `[inicio, vence]`; nulo o fecha inválida → último cuarto (comportamiento anterior, sin cambios en los tests existentes).
- Tests: `plataforma/ui/src/logica/plazo.test.ts` (instante exacto, prioridad sobre la fracción, acotado antes del inicio y después del vencimiento, nulo/inválido, cumplido y vencido intactos) y `plataforma/ui/src/componentes/panel-y-reloj.test.tsx` (jsdom: clase, cifra, leyenda y avance cambian juntos; sin aviso, igual que antes; aviso fuera del plazo no rompe).
- Diferencia que queda fuera de alcance (otro módulo): el tablero da «vencido» con `ahora > vence` y `estadoDePlazo` con `ahora >= vence`; en el milisegundo exacto del vencimiento la insignia dice «por vencer» y la cinta «vencido». Si importa, va en una tarea de `modulos/sucesos` (T1-153 conecta el tablero).
- Sin pantallas tocadas en `apps/web` ni `modulos/*/src/web`: no aplica e2e. La revisión se hizo en la misma sesión con los criterios de `revisor-codigo` y `revisor-ui` (no había herramienta de subagentes disponible); hallazgo corregido: una fecha inválida en `avisoDesde` dejaba el reloj siempre «corriendo».
