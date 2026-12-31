---
id: T2-124
titulo: Plan: se acepta el ADR 0026 y seguimientos de las PR #686, #687, #688 y #689
etapa: 2
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Aceptar la frontera con la seguridad vital, para que T2-60 pueda empezar, y poner al día los registros.

## Criterio de aceptación

- El ADR 0026 queda aceptado por delegación. Cambia solo su línea «Estado:».
- `plan/revision-final.md`, `plan/decisiones.md` y `plan/handoff-cierre.md` están al día con lo integrado hasta esta PR.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs`, sin errores.

## Notas

- **Cambia una tarea que ya existía, sin sacar ningún criterio:** T2-117 suma la marca de los trenes que pasaron de pasajeros a carga, y espera a T2-118. Se había hablado de T2-48, pero es de `apps/api` y la lista es de tráfico.
- El texto de `plan/requisitos` no se toca.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** quedó aceptado el ADR 0026: qué puede mandar el sistema al STC, y que aflojar una restricción pide dos personas distintas. T2-117 suma una marca, que no se puede sacar, en los trenes que pasaron de pasajeros a carga. El handoff suma la comprobación de las copias de la exportación en el almacén. No cambia código.
- **Por qué es sensible:** una restricción levantada antes de tiempo puede causar un accidente (técnico 9.3.1 inc. 3; BS 38, ARO, arts. 10 y 12). Un tren de pasajeros cargado como carga circula sin el acto que lo aprueba.
- **Qué mirar:** ¿revisó el ADR 0026 un responsable de seguridad ferroviaria, contra el manual del STC, antes de conectar un adaptador real? ¿Alcanza con una persona para pasar un tren de pasajeros a carga?
- **Si está mal:** se cambia con otro ADR y otra PR de plan. Ningún dato cambia.
