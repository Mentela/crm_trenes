---
id: T1-460
titulo: Plan: seguimientos de las PR 454 a 468
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que pidió la sesión de revisión en las PR #454, #464 y #466, el arreglo de la falla intermitente del CI que se vio en las PR #463 y #468, y las filas de la revisión final de las PR #464, #465 y #466.

## Criterio de aceptación

- Existen las tareas T1-459, T1-461 y T1-462.
- El criterio de T1-456 incluye el evento de la versión del plan de respuesta.
- `plan/revision-final.md` tiene las filas de esas tres PR; `plan/decisiones.md` y `plan/handoff-cierre.md`, las tres decisiones y el cuidado antes del primer envío a la CNRT.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:**
  - [T1-459](T1-459-archivos-el-minio-de-prueba-prueba-otro-puerto-si-se-lo-ganan.md): Archivos: el MinIO de prueba prueba con otro puerto si se lo ganan.
  - [T1-461](T1-461-identidad-los-jefes-de-up-del-realm-de-desarrollo-ven-todas-las-empresas-de-sus-lineas.md): Identidad: los Jefes de UP del realm de desarrollo ven todas las empresas de sus líneas.
  - [T1-462](T1-462-exportacion-un-pedido-aprobado-cuyo-trabajo-ya-no-existe-pasa-a-fallido.md): Exportación: un pedido aprobado cuyo trabajo ya no existe pasa a fallido.
- **Otras tareas que cambian:** [T1-456](T1-456-sucesos-reservar-los-datos-personales-del-plan-de-respuesta-y-de-dos-eventos.md), el título, el objetivo, un criterio y una nota, para sumar el evento `sucesos.version-del-pre-registrada`.
- T1-424 dice `modulo: apps/web`, pero por el ADR 0010 su pantalla va en `modulos/bienes/src/web`. Cambiar el módulo de una tarea cargada lo decide Lorenzo: queda como está y no se toma hasta entonces.
- La PR #454 sigue abierta: su fila de la revisión final va cuando se integre. La decisión que tomó la sesión de revisión en esa PR ya se anota.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** T1-456 pide ahora que el evento que avisa una versión nueva del plan de respuesta deje de llevar el motivo, y que lleve el responsable solo si es un cargo. Se cargan tres tareas: T1-459, un arreglo de los tests que frena el CI; T1-461, el alcance de dos usuarios inventados del entorno de desarrollo; y T1-462, los pedidos de exportación que quedan aprobados sin trabajo. Quedan anotadas tres decisiones de la sesión de revisión. No cambia código.
- **Por qué es sensible:** define qué datos personales salen en los avisos a otros sistemas (Ley 25.326) y quién puede emitir y validar los documentos a la CNRT (técnico 8.4.1; contrato 7.6.5.1 y 24.1.3.1; SO-PE-001, formulario /01).
- **Qué mirar:** ¿está de acuerdo en que la CNRT vea en el parte y en el registro qué empresa cargó cada suceso?
- **Si está mal:** se corrige el criterio de la tarea antes de tomarla. Lo que ve la CNRT se cambia en la plantilla de los documentos de T1-72, antes del primer envío real.
