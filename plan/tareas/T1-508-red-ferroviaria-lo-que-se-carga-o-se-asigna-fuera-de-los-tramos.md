---
id: T1-508
titulo: Red ferroviaria: lo que se carga o se asigna fuera de los tramos
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-434]
requisitos: [REQ-RED-003, REQ-RED-006]
requiere_humano: true
---

## Objetivo

[T1-434](T1-434-red-ferroviaria-prioridad-alta-correr-un-tramo-no-deja-colgado-lo-que-tiene-encima.md) controla lo que un tramo tiene encima solo al correrlo. Quedan dos huecos: asignar un responsable desde antes de un cambio controla los km solo del día en que empieza, y una estación, un paso a nivel o una obra de arte se puede cargar en un km que no es de ningún tramo, sin aviso.

## Criterio de aceptación

- **Asignar un responsable:** se controlan los km todos los días en que rige la asignación. Si algún día una parte cae fuera de los tramos, se rechaza y se dice desde qué día.
- **Cargar una estación, un paso o una obra fuera de los tramos:** se avisa, no se rechaza. Los listados de los anexos se cargan como vienen, aunque un km no cierre con el del ramal.
- El aviso se ve también antes de confirmar el Acta de TdP, con la lista de lo que quedó afuera.
- El aviso cuenta también lo que quedó en un km sin tramo después de sacar un tramo o de dar de baja un límite.
- La lista lleva el tipo, el id y el km, sin nombres.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2, 7.2.10.2 y 21.1; técnico 24.1.3; REQ-RED-003 y REQ-RED-006.

## Notas

- **Sensible, prioridad media:** quién es responsable de un tramo decide qué ve un subcontratista, y lo que se avisa entra en el acta.
- Si la pantalla del acta necesita un cambio, va en esta tarea solo si es del módulo.
- Pedida por la sesión de revisión en la PR #520, 2026-12-25. En la PR #527 la hizo condición de la primera toma de posesión.
