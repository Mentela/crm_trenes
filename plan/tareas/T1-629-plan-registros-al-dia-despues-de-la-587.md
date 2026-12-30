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

Poner al día `plan/handoff-cierre.md` y `plan/decisiones.md` con lo decidido entre el 2026-12-28 y el 2026-12-30. Esperaban a que entrara la PR #587, que cambiaba los mismos archivos. De paso, anotar en `plan/revision-final.md` lo integrado después de la #613 y cargar la tarea que pidió la sesión de revisión, [T1-630](T1-630-archivos-el-minio-de-prueba-usa-un-puerto-fuera-del-rango-de-salida.md).

## Criterio de aceptación

- El handoff dice, por cada momento (datos reales, primera toma de posesión, red real, primer envío a la CNRT, primer acceso de la CNRT, primera suscripción externa, exportación final), qué tareas faltan, y no pide las que ya están.
- Tiene los cuidados del despliegue y las preguntas nuevas para el asesor.
- `plan/decisiones.md` suma una fila por decisión, con quién la tomó, sin cambiar las que estaban. Las que reemplazan a otra dicen a cuál.
- `plan/revision-final.md` tiene las filas de las PR #579, #582, #587, #596, #597, #610, #611, #615, #616, #619, #623, #624 y #626, sin tocar las que ya estaban.
- T1-630, T1-633 y T2-98 están cargadas, y T2-28, T2-83, T2-89 y T2-92 ajustadas, con los criterios que pidió la sesión de revisión.
- Lo que depende de una PR sin integrar lo dice, con su número.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs` no dan errores.

## Notas

- Completa lo que [T1-578](T1-578-plan-seguimientos-de-las-pr-584-a-591.md) dejó para el plan siguiente.
- **PR sin integrar al escribir esto:** #589, #614, #617, #618, #620, #621 y #625. Al integrar cada una hay que pasar a «ya está» lo que el handoff y las decisiones dicen de ella, y sumar su fila en `plan/revision-final.md` si su tarea trae la sección.
- Las tareas que nacen en esas PR van sin enlace, como «T1-623 (PR #617)».
- La PR #601 ([T1-589](T1-589-datos-de-prueba-los-tests-de-la-carga-no-dependen-de-la-medianoche-argentina.md)) ya está integrada y no lleva fila: su tarea no trae la sección «Para la revisión final».
- **[T1-611](T1-611-red-ferroviaria-prioridad-alta-el-acta-congela-toda-la-red-recibida.md) depende de [T2-01](T2-01-red-ferroviaria-velocidad-y-carga-vigentes.md), que es de la etapa 2,** y va antes de la primera toma de posesión: hay que adelantarla.
- La decisión sobre el expediente sin la firma del operador va en la PR #620, no acá. Las dos agregan filas en el mismo lugar de `plan/decisiones.md`: la que entre segunda conserva las de las dos.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** media
- **Qué cambió:** la lista de lo que falta antes de producción quedó al día. Salieron las tareas ya hechas y entraron las nuevas, cada una con el momento antes del cual tiene que estar: cargar datos reales, la primera toma de posesión, el primer envío a la CNRT y otros. Suma cuidados del despliegue, preguntas para el asesor, las decisiones del 29 y el 30 de diciembre y las filas de esta revisión final de trece PR ya integradas. Se suman tres tareas. T1-630: el almacén de archivos que levantan los tests usa un puerto que las conexiones salientes no ocupan. T1-633: la CNRT ve que se anuló un envío. T2-98: el worker recibe las precauciones para la red. Cambian cuatro que ya existían: T2-28 suma T2-89 y T2-91 a sus dependencias y T2-83 suma T2-98; T2-89 fija cómo se prueban las rutas nuevas de tráfico; y T2-92 responde a un vinculado que un borrador no existe, en vez de decirle que no puede verlo. No cambia código.
- **Por qué es sensible:** es la lista que se mira antes de cargar datos de personas, firmar la primera acta, mandarle algo a la CNRT o conectar un sistema externo. Si falta una condición, se puede dar ese paso antes de tiempo.
- **Qué mirar:** ¿falta alguna condición antes de la primera toma de posesión, que es lo que después no se puede corregir? ¿Las decisiones dicen lo que de verdad se decidió, y quién? ¿Se le mandaron al asesor las preguntas nuevas?
- **Si está mal:** se corrige en otra PR de plan. Ningún dato cambia. Si ya se dio el paso, hay que ver qué quedó guardado: lo que el acta congela y lo que lleva la auditoría no se cambia después.
