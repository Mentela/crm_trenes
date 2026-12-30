---
id: T1-591
titulo: Plan: la red del log en común y seguimientos de las PR 594 a 600
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar las dos tareas que pidió la revisión de la #599 y anotar en la revisión final lo integrado después de la #595.

## Criterio de aceptación

- `plan/revision-final.md` tiene las filas de las PR #594, #598 y #599, sin tocar las que ya estaban.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Antes de cargar datos reales:** [T1-592](T1-592-nucleo-prioridad-alta-la-red-que-resume-los-errores-del-log-la-comparten-la-api-y-el-worker.md) (núcleo), después [T1-582](T1-582-worker-prioridad-alta-una-tarea-que-falla-no-deja-datos-de-personas-en-el-log.md) (worker), que cambia, y [T1-593](T1-593-api-una-respuesta-que-falla-al-enviarse-no-le-muestra-el-error-al-usuario.md) (API).
- **[T1-582](T1-582-worker-prioridad-alta-una-tarea-que-falla-no-deja-datos-de-personas-en-el-log.md):** ahora depende de T1-592, usa la misma clave que la API y mira también lo que guarda pg-boss.
- La #600 ([T1-588](T1-588-sucesos-el-test-de-las-alertas-de-relojes-espera-a-que-se-pueda-limpiar-la-tabla.md)) no es sensible y no lleva fila.
- `plan/handoff-cierre.md` y `plan/decisiones.md` siguen esperando a la PR #587, como dice [T1-578](T1-578-plan-seguimientos-de-las-pr-584-a-591.md).
- Las PR #579, #582, #585, #589, #596, #597 y #601 no estaban integradas al escribir esta: sus filas van en el plan que siga.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** se suman dos tareas. T1-592 pone en un lugar común la función que saca los datos de personas de lo que cualquiera escribe en el log, y T1-593 hace que una respuesta que falla al enviarse no le muestre el error interno al usuario. Cambia T1-582: depende de T1-592, usa la misma función y revisa también lo que la cola de trabajos guarda de una falla. No cambia código.
- **Por qué es sensible:** las tres van antes de cargar datos reales, porque el mensaje de un error de la base puede citar a una persona (Ley 25.326, arts. 4 y 9).
- **Qué mirar:** ¿falta algún otro lugar donde un error pueda quedar escrito o salir hacia afuera? Queda aparte el log de PostgreSQL, que es una pregunta para Lorenzo.
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
