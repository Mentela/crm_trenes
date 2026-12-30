---
id: T1-617
titulo: Red ferroviaria: tests que faltan en las correcciones de km
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-560]
requisitos: [REQ-RED-033]
requiere_humano: true
---

## Objetivo

Al revisar [T1-560](T1-560-red-ferroviaria-prioridad-alta-una-correccion-armada-antes-de-correr-el-tramo-da-409.md) quedaron controles que se pueden sacar sin que falle ningún test, y un pedido que responde un error que no ayuda. **Va antes de cargar la red real.**

## Criterio de aceptación

- Un test que falla con cada rotura: `exigirNumeracionDelDato` mira siempre hoy para un `mal-cargado` ya terminado, en un paso y en una obra; `ultimo` no tiene en cuenta `baja_cambio_id`; `segmentosDelUsuario` lee `numeracion` después de los km.
- Un `cambio` de segmento sin `vigenteDesde` responde 422 «Indicá qué día cambió», como en pasos y obras. Hoy da 409 y manda a leer la red de hoy.
- Tests por ruta, atendidos con `crm_app`, vistos en rojo antes. OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-033.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Opcional: que la descripción de `/red/tramos` diga que sus km no traen `numeracion`.
- Decidida por la sesión de revisión en la PR #609, 2026-12-29, por delegación.
