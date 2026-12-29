---
id: T1-604
titulo: Núcleo: el resumen de un error reconoce los códigos de Fastify y no falla si no puede leer un dato
etapa: 1
modulo: plataforma/nucleo
estado: lista
depende: [T1-592]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Dos detalles de `src/erroresEnRegistros.ts`, vistos al revisar las PR #605 y #610. Un código de Fastify (`FST_…`) no pasa por `codigoConocido`, así que un segundo envío queda en el log sin decir qué fue. Y un objeto con un getter que lanza hace fallar el resumen, en lugar de quedar como ilegible.

## Criterio de aceptación

- `codigoConocido` acepta los códigos `FST_` con la forma que usa Fastify, y nada más: un texto con un nombre de persona detrás de `FST_` no pasa. Con test.
- `datoSinErrores` y el recorrido del primer argumento, que usan `Object.entries`, no lanzan si falla un getter: ese dato queda `ilegible` y los demás se escriben. Con test de cada uno.
- Tests vistos en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; Ley 25.326, arts. 4 y 9.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Pedida por la sesión de revisión en la PR #610, 2026-12-29, como baja. No tiene fecha.
