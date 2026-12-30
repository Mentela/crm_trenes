---
id: T1-596
titulo: Red ferroviaria: el sentido de dos versiones que pasan a cubrir la misma vía
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-556]
requisitos: [REQ-RED-010]
requiere_humano: true
---

## Objetivo

La revisión de [T1-556](T1-556-red-ferroviaria-prioridad-alta-ninguna-correccion-cambia-o-deja-atras-otra-version-sin-avisar.md) confirmó tres detalles del orden de las puntas. Ninguno guarda un km equivocado.

## Criterio de aceptación

- **Dos versiones que pasan a cubrir la misma vía recién con la corrección** (`src/dominio/correccionTrasCorrer.ts`) quedan escritas en sentidos opuestos, y la corrección siguiente da 422. Se arregla, o `SPEC.md` lo dice como límite. Caso: tramo 0 a 10; velocidad de 0 a 4 desde el 1 de enero; el tramo pasa a 10 a 0 el 1 de febrero; `cambio` desde el 1 de marzo con `kmHasta` 4; `cambio` desde el 1 de febrero con `kmDesde` 6 y `kmHasta` 4; `mal-cargado` de la de hoy con `kmDesde` 7.
- **`gira` tiene un test que la cuida.** Si se la reemplaza por `cambiaDeLado`, hoy no falla ninguno. Caso: tramos 0 a 6 y 6 a 12; velocidad de 9 a 7 desde el 1 de enero; `cambio` desde el 1 de febrero con `kmHasta` 6; el segundo tramo se invierte el 1 de abril; `cambio` desde el 1 de abril a 7 y 11; `cambio` de valor desde el 1 de mayo; `mal-cargado` de la de abril con `kmDesde` 6 y `kmHasta` 2. Tiene que quedar de 6 a 2 en abril y en mayo.
- **Sacar la regla `dudosa` sí cambia algunos resultados,** y la nota de T1-556 dice que no: la nota de esta tarea lo corrige. El comportamiento está aceptado, porque es el que había antes de T1-556 y la versión sale en `corregidos`. Caso: tramo 4 a 8; velocidad de 7 a 8 desde el 1 de enero; el tramo pasa a 8 a 4 el 1 de mayo; `cambio` desde el 10 de mayo con `kmDesde` 6; `cambio` desde el 1 de mayo con `kmDesde` 4 y `kmHasta` 5. Da 201 y la del 10 de mayo, que iba de 6 a 4, queda de 6 a 5.
- `SPEC.md` dice desde qué día se cuenta «en el medio», y que el límite de dos correcciones del mismo microsegundo no es solo el de una a cada lado de un corrimiento: pasa también, por ejemplo, con un `cambio` de valor en junio y uno de km en abril.
- Tests por ruta. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-010; contrato 5.4.2.

## Notas

- Prioridad baja, sin fecha. Es sensible, porque toca los km que congela el acta. Lleva la sección «Para la revisión final»: tema 1, prioridad media.
- Decidida por la sesión de revisión en la PR #585, 2026-12-29, por delegación.
