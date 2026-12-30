---
id: T1-577
titulo: Plan: avisos para quien opera el sistema y ADR 0024
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Aceptar el [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md) con sus cuatro enmiendas y cargar las tareas para construirlo. Hoy ningún aviso le llega a la persona que opera el sistema.

## Criterio de aceptación

- El ADR 0024 queda aceptado, con sus cuatro enmiendas.
- T1-570, T1-571 y T1-572 están cargadas, y T1-427 puede seguir cuando esté T1-570.
- `plan/decisiones.md` y `plan/handoff-cierre.md` dicen qué se decidió y qué falta antes de producción.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **La decide Lorenzo.** Suma un paquete nuevo, `plataforma/operacion`, y cambia el texto de un ADR además de su estado. La sesión de revisión la recomienda (PR #580).
- **Tareas nuevas:** [T1-570](T1-570-operacion-avisos-para-quien-opera-el-sistema.md) (el paquete), [T1-571](T1-571-api-leer-y-cerrar-los-avisos-de-operacion.md) (la API) y [T1-572](T1-572-web-los-avisos-de-operacion-en-panorama.md) (la pantalla). Van después de las de prioridad alta.
- **Tarea que cambia:** [T1-427](T1-427-worker-un-resto-de-exportacion-que-no-se-puede-borrar-le-llega-a-una-persona.md) vuelve a `lista` y depende de T1-570.
- Si no se acepta, el ADR sigue en `Propuesta`, T1-427 sigue bloqueada y la cola se revisa a mano todos los días, como hoy (handoff, sección c).

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** se acepta el ADR 0024. Los avisos para quien opera el sistema se guardan en la base y se muestran en la pantalla de inicio al rol de administración. El primero es el de una carpeta con datos personales que no se pudo borrar. Se suman T1-570, T1-571 y T1-572. Cambia el estado de una tarea, T1-427: bloqueada → lista, y pasa a depender de T1-570. No cambia código.
- **Por qué es sensible:** decide quién se entera de que quedaron datos personales sin borrar en un disco, y quién puede ver en qué máquina y en qué carpeta (Ley 25.326, art. 9).
- **Qué mirar:** ¿quién va a operar el sistema, y puede tener el rol de administración, que también pide y aprueba exportaciones completas? Si no, hace falta un rol propio antes de producción.
- **Si está mal:** se cambia con un ADR nuevo. Volver atrás es dejar de escribir los avisos y sacar la pantalla: ningún dato del negocio cambia.
