---
id: T1-543
titulo: Plan: seguimientos de las PR 552 a 554
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Anotar en la revisión final las PR #552 y #553, dar por cumplida la condición que cerró y cargar la tarea que necesita la PR #554.

## Criterio de aceptación

- `plan/revision-final.md` tiene las filas de las PR #552 y #553, sin tocar las que ya estaban.
- `plan/handoff-cierre.md` y `plan/decisiones.md` dicen qué se cumplió y qué se decidió.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tarea nueva:** [T1-544](T1-544-worker-el-test-del-tope-de-tamano-de-los-pdf-del-acta-usa-un-archivo-distinto-del-registrado.md). La necesita T1-533, que la suma a `depende` en su propia PR.
- **Tarea que cambia:** [T1-536](T1-536-bienes-salida-para-una-foto-que-esta-en-el-almacen-y-no-se-puede-asentar.md) suma un criterio, el test del orden al anotar las guardadas que faltan.
- **Condiciones de la primera toma de posesión que faltan:** T1-420, T1-422, T1-500 y T1-517.
- Las PR #543, #551 y #554 no estaban integradas al escribirla: van en la próxima PR de plan.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** media
- **Qué cambió:** el handoff da por cumplida la salida de los PDF del acta perdidos (T1-534), que era condición de la primera toma de posesión. Se suma T1-544, que cambia la preparación de un test del worker que ya estaba, sin cambiar lo que exige, y le suma otro. T1-536 suma un criterio: un test de dos pedidos a la vez. No cambia código.
- **Por qué es sensible:** dice qué falta y qué no antes de la primera toma de posesión, y autoriza a tocar un test que cuida la evidencia del acta (contrato 5.4.2).
- **Qué mirar:** ¿quién va a investigar los PDF del acta que estaban guardados y aparecen en la lista de perdidos? El handoff lo deja sin definir.
- **Si está mal:** se cambia en otra PR de plan. T1-544 no toca lo que hace el sistema: solo sus tests y comentarios.
