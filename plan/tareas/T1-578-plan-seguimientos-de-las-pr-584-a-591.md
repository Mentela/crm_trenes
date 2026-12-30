---
id: T1-578
titulo: Plan: seguimientos de las PR 584 a 591
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Anotar en la revisión final las PR integradas desde la #584 y cargar las tareas que salieron de la revisión.

## Criterio de aceptación

- `plan/revision-final.md` tiene las filas de las PR #584, #586, #588, #590 y #591, sin tocar las que ya estaban.
- Las tareas nuevas dicen de qué son condición.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Antes de cargar datos reales:** [T1-580](T1-580-nucleo-prioridad-alta-lo-que-queda-de-un-error-en-el-log-sin-datos-de-personas.md) (núcleo), [T1-581](T1-581-api-prioridad-alta-un-error-no-controlado-no-deja-datos-de-personas-en-el-log.md) (API), [T1-582](T1-582-worker-prioridad-alta-una-tarea-que-falla-no-deja-datos-de-personas-en-el-log.md) (worker) y [T1-586](T1-586-sucesos-una-ayuda-pide-no-escribir-nombres-en-los-datos-que-quedan-a-la-vista.md) (sucesos).
- **Antes de la primera toma de posesión:** [T1-583](T1-583-worker-prioridad-alta-los-tests-de-los-pdf-del-acta-siembran-el-pedido-con-su-valor-al-azar.md) (worker) y [T1-584](T1-584-bienes-prioridad-alta-la-base-exige-el-valor-al-azar-del-inventario-inicial.md) (bienes).
- **Antes de la primera suscripción externa:** [T1-579](T1-579-sucesos-el-aviso-externo-del-envio-sin-si-salio-tarde-y-tambien-su-anulacion.md) (sucesos).
- **Sin fecha:** [T1-585](T1-585-archivos-un-solo-filtro-para-los-errores-del-almacen.md) (archivos).
- **Tareas que cambian:** [T1-554](T1-554-sucesos-prioridad-alta-marcar-en-la-pantalla-lo-que-se-reserva-a-mano.md) suma el aviso de textos parecidos. [T1-555](T1-555-sucesos-prioridad-alta-que-textos-libres-de-un-suceso-leen-los-externos.md) depende de T1-559 y suma las copias sin decidir y el hecho relevante.
- **Lo que falta, y va en el plan siguiente:** `plan/handoff-cierre.md` y `plan/decisiones.md`. Los cambia también la PR #587, que espera a Lorenzo, y tocarlos acá obligaría a rehacer su CI. Hasta entonces la condición de cada tarea está escrita en la tarea.
- Las PR #579 (T1-563), #582 (T1-559), #585 (T1-556), #589 (T1-565) y #592 (T1-567) no estaban integradas al escribir esta: sus filas van en el plan que siga a su integración. También la corrección del texto de T1-536 que pide T1-565.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** se suman ocho tareas. Antes de cargar datos reales, T1-580, T1-581 y T1-582 sacan del registro de actividad de la API y del worker lo que un error de la base puede citar de una persona, y T1-586 pide en la pantalla de un suceso no escribir nombres en los datos que quedan a la vista. Antes de la primera toma de posesión, T1-583 y T1-584 hacen que la base exija el número al azar del inventario inicial. Antes de conectar el primer sistema externo, T1-579 cambia qué se le avisa de un envío a la CNRT. T1-585 junta en un lugar un filtro que está repetido, sin fecha. Cambian las tareas T1-554 y T1-555. No cambia código.
- **Por qué es sensible:** dice qué falta antes de cargar datos de personas, de firmar la primera acta y de avisarle algo a un sistema externo (Ley 25.326; contrato 5.4.2 y 7.6.5.1).
- **Qué mirar:** ¿falta alguna condición? Estas todavía no están en la lista del handoff: las suma el plan siguiente.
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
