---
id: T1-445
titulo: Red ferroviaria: la ficha muestra el archivo importado y las observaciones
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-379]
requisitos: [REQ-RED-033]
requiere_humano: false
---

## Objetivo

La ficha de ubicación presenta el origen de cada tramo como «Anexo I del PBCP, p. 1, fila N», aunque la planilla importada sea otra. Tampoco muestra las observaciones de las obras de arte ni la fuente de las estaciones. Un dato inventado o sin verificar se lee como si fuera del pliego.

## Criterio de aceptación

- El origen del tramo nombra el archivo que se importó. Dice «Anexo I del PBCP» solo si la planilla es esa.
- La ficha muestra las observaciones de cada obra de arte y la fuente de cada estación, si las tienen.
- Con los datos de prueba, la ficha deja ver la marca «DATO DE PRUEBA» de tramos, obras y estaciones, con test.
- Se cumple `/delta4c-dev:ui`: estados, teclado y accesibilidad, con e2e. `pnpm verificar` en verde.

## Fuentes

- Circular 5, C62; REQ-RED-033.

## Notas

- Prioridad media.
- Pedida por la sesión de revisión en la PR #457, 2026-12-24.
