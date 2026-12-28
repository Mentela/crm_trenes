---
id: T1-506
titulo: Plan: seguimientos de las PR 514 a 520
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar las tareas que pidió la sesión de revisión en las PR #520 y #522, las filas de la revisión final de las PR #514 a #520 y lo que cambió del handoff.

## Criterio de aceptación

- `plan/revision-final.md` tiene una fila por cada una de las PR #514 a #520, sin tocar las que ya estaban.
- `plan/handoff-cierre.md` y `plan/decisiones.md` tienen la decisión nueva, y el handoff la instrucción de operación sobre las capas de la vía.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:** [T1-507](T1-507-red-ferroviaria-prioridad-alta-correr-un-tramo-lleva-sus-capas-de-via.md), [T1-508](T1-508-red-ferroviaria-lo-que-se-carga-o-se-asigna-fuera-de-los-tramos.md) y [T1-509](T1-509-exportacion-el-inventario-inicial-y-el-informe-conjunto-salen-sin-los-reservados.md).
- **Tareas que cambian:** en [T1-422](T1-422-red-ferroviaria-rutas-de-la-situacion-los-responsables-el-eje-y-las-acciones-legales.md) se suma adelantar el fin de una asignación a plazo fijo. [T1-498](T1-498-ambiente-prioridad-alta-la-auditoria-no-lleva-datos-de-personas-en-claro.md) pasa a depender de [T1-501](T1-501-sucesos-prioridad-alta-la-auditoria-guarda-un-compromiso-con-sal-en-vez-de-las-huellas-de-lo-exportado.md) y dice que las pantallas no cambian.
- En [T1-382](T1-382-red-ferroviaria-rutas-de-los-cambios-de-extension-con-acto-y-confirmacion.md) se anota lo que falta al desafectar un tramo.
- `docs/arquitectura.md`: una línea nueva aclara que STC y tráfico ya no exportan `tareas` ([T1-412](T1-412-stc-quitar-la-lista-de-tareas-que-el-worker-ya-no-usa.md)). El párrafo viejo no se toca.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** se suman tres tareas. T1-507 hace que correr un tramo lleve su clase de vía, sus velocidades, su carga por eje y su superestructura. T1-508 rechaza un responsable asignado fuera de los tramos y avisa si una estación, un paso o una obra se carga afuera. T1-509 hace que el inventario inicial y los informes conjuntos salgan en la exportación final sin los reservados, tapando solo los nombres. En T1-382 se anota que desafectar un tramo tampoco puede dejar nada fuera de la red. En T1-422 se pide poder adelantar el fin de una asignación a plazo fijo, y T1-498 pasa a depender de T1-501. En el handoff se dan por cumplidas tres condiciones (T1-434, T1-469 y T1-492) y se suma T1-507 a lo que falta antes de la primera toma de posesión. No cambia código.
- **Por qué es sensible:** dice qué falta y qué no falta antes de la primera toma de posesión. Si algo figura cumplido y no lo está, nadie lo va a mirar.
- **Qué mirar:** ¿está bien que una estación, un paso a nivel o una obra de arte en un km que no es de ningún tramo se acepte con un aviso, para poder cargar los anexos como vienen?
- **Si está mal:** se pide una tarea que lo rechace. Lo que ya se haya congelado con un acta no se puede deshacer; hoy no hay datos reales.
