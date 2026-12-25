---
id: T1-467
titulo: Plan: seguimientos de las PR 454 a 473
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que pidió la sesión de revisión en las PR #454 y #471, lo que salió de la revisión de las PR #467 y #472, los arreglos de dos fallas intermitentes del CI, y las filas de la revisión final de las PR #454, #469 y #470.

## Criterio de aceptación

- Existen las tareas T1-463 a T1-466, T1-468 y T1-469.
- `plan/revision-final.md` tiene las filas de esas tres PR; `plan/handoff-cierre.md`, el cuidado antes del primer envío a la CNRT y tres deudas menores.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:**
  - [T1-463](T1-463-bienes-el-motivo-correcto-cuando-dos-personas-confirman-a-la-vez-un-cierre-de-fotos.md): Bienes: el motivo correcto cuando dos personas confirman a la vez un cierre de fotos.
  - [T1-464](T1-464-datos-de-prueba-la-carga-suelta-su-candado-antes-de-terminar.md): Datos de prueba: la carga suelta su candado antes de terminar.
  - [T1-465](T1-465-sucesos-afinar-el-filtro-de-personas-en-los-textos-que-se-mandan-a-la-cnrt.md): Sucesos: afinar el filtro de personas en los textos que se mandan a la CNRT.
  - [T1-466](T1-466-api-limite-de-frecuencia-para-los-pdf-de-las-actas-de-toma-de-posesion.md): API: límite de frecuencia para los PDF de las actas de toma de posesión.
  - [T1-468](T1-468-red-ferroviaria-partir-un-segmento-de-clase-sin-pedir-otro-acto.md): Red ferroviaria: partir un segmento de clase sin pedir otro acto.
  - [T1-469](T1-469-worker-la-exportacion-final-sin-reservados-no-lleva-la-huella-del-contenido-que-no-sale.md): Worker: la exportación final sin reservados no lleva la huella del contenido que no sale.
- Ninguna tarea existente cambia.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** se cargan seis tareas. T1-465 afina qué causas y medidas se tapan en los documentos para la CNRT, y queda en el handoff como condición para el primer envío real. T1-463 corrige el motivo que se informa cuando dos personas confirman a la vez el cierre de una foto. T1-464 corrige el candado de la carga de datos de prueba. T1-466 limita con qué frecuencia se suben los PDF de las actas de toma de posesión. T1-468 deja partir un segmento de vía para cargar dos clases recibidas, y también queda en el handoff, antes de la primera toma de posesión. T1-469 saca de la exportación final la huella del contenido que no se entrega. No cambia código.
- **Por qué es sensible:** define qué datos personales pueden salir hacia la CNRT (Ley 25.326).
- **Qué mirar:** ¿alcanza con que T1-465 esté antes del primer envío real, si mientras tanto quien envía lee las causas y las medidas?
- **Si está mal:** se corrige el criterio de la tarea antes de tomarla. Ningún documento sale solo: lo envía una persona.
