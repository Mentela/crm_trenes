---
id: T1-497
titulo: Red ferroviaria: prioridad alta: sacar un tramo mal incorporado y corregir una fila mal cargada
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-433]
requisitos: [REQ-RED-004, REQ-RED-007]
requiere_humano: true
---

## Objetivo

Al dar de baja un límite mal cargado se pueden incorporar las filas del listado que habían quedado afuera ([T1-433](T1-433-red-ferroviaria-prioridad-alta-dar-de-baja-un-limite-de-la-concesion-mal-cargado.md)). Si una se incorporó por error, no hay ruta para sacarla. Tampoco la hay para corregir una fila del listado mal cargada. **Tiene que estar antes de la primera toma de posesión:** lo que congela el acta no se edita.

## Criterio de aceptación

- Hay una ruta para sacar un tramo incorporado por error.
- Hay una ruta para corregir una fila mal cargada, también si cruza otro límite que vale.
- De dos filas superpuestas entra la que se cargó primero. Se puede elegir la otra.
- Si después de la baja se importó otra vez el listado y entró un tramo que cruza el km del límite, se puede llegar a volver a cargar ese límite. Hoy responde 409 `tramo-cruza-limite` y no hay salida.
- Solo antes del acta, con motivo y sin borrar nada: queda qué decía y quién lo cambió. Con un acta pendiente responde 409.
- Repetir la importación no deshace lo corregido ni lo duplica.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; circular 5, C62; REQ-RED-004 y REQ-RED-007.

## Notas

- **Sensible, prioridad alta:** cambia qué se congela con el acta.
- [T1-434](T1-434-red-ferroviaria-prioridad-alta-correr-un-tramo-no-deja-colgado-lo-que-tiene-encima.md) trata otra cosa: qué pasa con lo que un tramo tiene encima cuando se corre. Conviene hacerla antes.
- Pedida por la sesión de revisión en la PR #513, 2026-12-25.
