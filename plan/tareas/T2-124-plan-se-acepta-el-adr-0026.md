---
id: T2-124
titulo: Plan: se acepta el ADR 0026, la frontera con la seguridad vital
etapa: 2
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Aceptar la frontera con la seguridad vital, para que T2-60 pueda empezar.

## Criterio de aceptación

- El ADR 0026 queda aceptado por delegación. Cambia solo su línea «Estado:».
- La decisión está en `plan/decisiones.md` y en la sección a de `plan/handoff-cierre.md`.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs`, sin errores.

## Notas

- **La integra Lorenzo:** `pr.mjs` frena una PR que decide un ADR con una tarea que nace en ella.
- La PR nació con otros seguimientos, que pasaron a la PR de plan siguiente. Su descripción los nombra todavía.
- No cambia ninguna otra tarea.
- El texto de `plan/requisitos` no se toca.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** quedó aceptado el ADR 0026: qué puede mandar el sistema al STC, y que aflojar una restricción pide dos personas distintas. No cambia código.
- **Por qué es sensible:** una restricción levantada antes de tiempo puede causar un accidente (técnico 9.3.1 inc. 3; BS 38, ARO, arts. 10 y 12).
- **Qué mirar:** ¿revisó el ADR 0026 un responsable de seguridad ferroviaria, contra el manual del STC, antes de conectar un adaptador real?
- **Si está mal:** se cambia con otro ADR y otra PR de plan. Ningún dato cambia.
