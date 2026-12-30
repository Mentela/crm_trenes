---
id: T1-629
titulo: Plan: el handoff y las decisiones al día
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Poner al día `plan/handoff-cierre.md` y `plan/decisiones.md` con lo decidido entre el 2026-12-28 y el 2026-12-30. Esperaban a que entrara la PR #587, que cambiaba los mismos archivos.

## Criterio de aceptación

- El handoff dice, por cada momento (datos reales, primera toma de posesión, red real, primer envío a la CNRT, primer acceso de la CNRT, primera suscripción externa, exportación final), qué tareas faltan, y no pide las que ya están.
- Tiene los cuidados del despliegue y las preguntas nuevas para el asesor.
- `plan/decisiones.md` suma una fila por decisión, con quién la tomó, sin cambiar las que estaban. Las que reemplazan a otra dicen a cuál.
- Lo que depende de una PR sin integrar lo dice, con su número.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs` no dan errores.

## Notas

- Completa lo que [T1-578](T1-578-plan-seguimientos-de-las-pr-584-a-591.md) dejó para el plan siguiente.
- **PR sin integrar al escribir esto:** #579, #582, #589, #596, #601, #610, #611, #614, #616, #617, #618, #619 y #620. Al integrar cada una hay que pasar a «ya está» lo que el handoff dice de ella. La #601 ([T1-589](T1-589-datos-de-prueba-los-tests-de-la-carga-no-dependen-de-la-medianoche-argentina.md)) no está en el handoff: al integrarla no hay nada que cambiar ahí.
- Las tareas que nacen en esas PR van sin enlace, como «T1-611 (PR #619)».
- **T1-611 depende de [T2-01](T2-01-red-ferroviaria-velocidad-y-carga-vigentes.md), que es de la etapa 2,** y va antes de la primera toma de posesión: hay que adelantarla.
- La decisión sobre el expediente sin la firma del operador va en la PR #620, no acá. Las dos agregan filas en el mismo lugar de `plan/decisiones.md`: la que entre segunda conserva las de las dos.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** media
- **Qué cambió:** la lista de lo que falta antes de producción quedó al día. Salieron las tareas ya hechas y entraron las nuevas, cada una con el momento antes del cual tiene que estar: cargar datos reales, la primera toma de posesión, el primer envío a la CNRT y otros. Suma cuidados del despliegue, preguntas para el asesor y las decisiones del 29 de diciembre. No cambia código.
- **Por qué es sensible:** es la lista que se mira antes de cargar datos de personas, firmar la primera acta, mandarle algo a la CNRT o conectar un sistema externo. Si falta una condición, se puede dar ese paso antes de tiempo.
- **Qué mirar:** ¿falta alguna condición antes de la primera toma de posesión, que es lo que después no se puede corregir? ¿Las decisiones dicen lo que de verdad se decidió, y quién? ¿Se le mandaron al asesor las preguntas nuevas?
- **Si está mal:** se corrige en otra PR de plan. Ningún dato cambia. Si ya se dio el paso, hay que ver qué quedó guardado: lo que el acta congela y lo que lleva la auditoría no se cambia después.
