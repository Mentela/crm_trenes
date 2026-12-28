---
id: T1-561
titulo: Red ferroviaria: mensajes, tope y tests de las correcciones después de correr un tramo
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-560]
requisitos: [REQ-RED-010, REQ-RED-033]
requiere_humano: true
---

## Objetivo

[T1-517](T1-517-red-ferroviaria-prioridad-alta-despues-de-correr-un-tramo-los-km-se-comparan-en-una-misma-numeracion.md) dejó mensajes que pueden mandar a un km equivocado, un tope que se reinicia y código que se puede romper sin que falle un test. **Tiene que estar antes de cargar la red real.**

## Criterio de aceptación

- **El km para partir es el de hoy.** `bordes` busca las juntas de hoy con los km de la versión vieja (`particionDeSegmento.ts`). A 10-20 y B 20-30 pasan a 34-24 y 34-44: dice 24 y es 34.
- El 422 al adelantar el inicio dice de qué fecha es el km.
- El OpenAPI de las correcciones no promete pasos siempre: puede no haberlos.
- El 422 de la vía de más dice que los km abarcan un hueco, y no que «no encontró pasos», porque no los busca.
- Si el pedido cambia también la vía, el 422 no confunde: `porQueNoEntra` usa la vía leída y «esta misma corrección» ensaya solo los km.
- El tope de 400 ensayos es del pedido entero: hoy se reinicia en cada vuelta. Se midieron entre 1,6 y 3,9 segundos con la API detenida y los candados tomados. La nota dice cuánto tarda ahora el peor caso.
- Un test que falle si se rompe cada uno de estos, o se saca el código si ya no se alcanza: el acto por vía al corregir (`pideActoPorLoQueRegia`), el acto en el ensayo, `conLasIguales`, `exigirSoloLoPedido`, `conLasDeOtrosPuntos` y `quedaBien`.
- Una fila importada que termina en un hueco no deja un segmento sobre km sin tramo, si el arreglo es simple. Si no lo es, la nota lo explica y se propone otra tarea.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`, vistos en rojo antes; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; anexo IV 5.2; REQ-RED-010 y REQ-RED-033.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Decidida por la sesión de revisión en la PR #543, 2026-12-28.
