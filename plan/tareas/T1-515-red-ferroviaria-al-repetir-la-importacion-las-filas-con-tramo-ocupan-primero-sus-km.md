---
id: T1-515
titulo: Red ferroviaria: al repetir la importación, las filas con tramo ocupan primero sus km
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-497]
requisitos: [REQ-RED-004]
requiere_humano: false
---

## Objetivo

Al repetir la importación de un listado de ramales, una fila que nunca se cargó puede ocuparle los km a otra que tiene su tramo. El informe da a las dos por rechazadas y el total de km sale mal. Los tramos quedan bien: el error está solo en el informe. Ya pasaba antes de [T1-497](T1-497-red-ferroviaria-prioridad-alta-sacar-un-tramo-mal-incorporado-y-corregir-una-fila-mal-cargada.md).

## Criterio de aceptación

- Las filas que ya tienen tramo ocupan primero sus km. La que nunca se cargó y se superpone con una de ellas sale rechazada por `superposicion`, y la otra cuenta como cargada, sin importar el orden en el archivo.
- El total de km del informe coincide con el de los tramos cargados.
- La primera importación de un archivo no cambia: vale la fila que está primero.
- Test por ruta, visto en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-004.

## Notas

- Orden: prioridad baja.
- Pedida por la sesión de revisión en la PR #527, 2026-12-25.
