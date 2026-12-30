---
id: T1-595
titulo: Red ferroviaria: una corrección dice qué otras versiones se tocan en ese punto y no cambiaron
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-556]
requisitos: [REQ-RED-010, REQ-RED-033]
requiere_humano: true
---

## Objetivo

Al corregir los km de una versión, otra del mismo segmento puede tener una punta en ese mismo lugar de la vía, pero cargada como el otro extremo (el `kmDesde` de una es el `kmHasta` de la otra). La corrección no le llega y se guarda con 201 sin decirlo. Lo que se corrigió queda bien y la otra no cambia, pero el sistema sabe que se tocan. Es un límite escrito en `SPEC.md` por [T1-556](T1-556-red-ferroviaria-prioridad-alta-ninguna-correccion-cambia-o-deja-atras-otra-version-sin-avisar.md). **Tiene que estar antes de la primera toma de posesión, porque el acta congela esos km.**

## Criterio de aceptación

- La corrección se guarda igual, con 201. No es un 422.
- La respuesta dice qué otras versiones se tocan con la corregida en ese punto y no cambiaron, con los días en que rigen y sus km. Si no hay ninguna, lo dice con una lista vacía.
- Vale con una inversión en el medio y también sin ella, que son muchas más.
- El ejemplo con inversión: tramos 11 a 18 y 18 a 27; velocidad de 18 a 25 desde el 1 de enero; `cambio` desde el 1 de mayo a 15 y 18; el segundo tramo pasa a 27 a 18 el 1 de mayo. Un `mal-cargado` de la versión de mayo con `kmHasta` 23 nombra la de enero, que sigue de 18 a 25.
- Una versión que la corrección sí cambió va en `corregidos`, como hoy, y no en esta lista. Una que comparte el número pero está en otro lugar de la vía no va en ninguna.
- Tests por ruta, atendidos con `crm_app`, vistos en rojo antes. OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; anexo IV 5.2; REQ-RED-010 y REQ-RED-033.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Hoy no hay pantalla para corregir un segmento. La tarea que la haga tiene que mostrar este aviso y nombrarlo en su criterio.
- Decidida por la sesión de revisión en la PR #585, 2026-12-29, por delegación.
