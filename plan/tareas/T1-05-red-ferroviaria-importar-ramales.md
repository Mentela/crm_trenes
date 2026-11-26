---
id: T1-05
titulo: Red ferroviaria: importación de los listados de ramales con informe de carga idempotente y totales por línea
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-04]
requisitos: [REQ-RED-002, REQ-RED-004]
requiere_humano: false
---

## Objetivo

Importar los listados de ramales de las tres líneas a tramos, sin corregir nada en silencio. Deja armado el informe de carga que reutilizan las importaciones siguientes del módulo (atributos, estaciones, PaN, OdA).

## Criterio de aceptación

- Cada fila queda como un tramo con todos sus campos y su origen; la longitud es la diferencia de progresivas en valor absoluto y, si difiere de la impresa en más de 1 m, el tramo queda observado con las dos cifras.
- Los tramos de un ramal no se superponen y los huecos se listan con sus km; un tramo más allá de un límite (T1-04) se carga marcado «fuera de la concesión».
- Cada fila rechazada u observada queda en el informe con archivo, página, fila, motivo (sin ramal, longitud cero, progresiva inválida, duplicado, superposición, celda vacía obligatoria) y texto original.
- Importar dos veces el mismo archivo da el mismo informe y no duplica tramos.
- Los totales por línea (en operación, sin operación, km de ramal y km-vía) se calculan y se devuelven junto a los impresos.
- Los fixtures son extractos de los listados públicos del pliego; la carga de producción es un paso operativo aparte.
- Pasa REQ-RED-002 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-RED-004 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- PBCP Belgrano anexo 1, p. 22; San Martín anexo 1, p. 24; Urquiza anexo 1, p. 21–22
- Hallazgos 09, 10, 12 y 13 en `docs/fuentes/hallazgos/`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
