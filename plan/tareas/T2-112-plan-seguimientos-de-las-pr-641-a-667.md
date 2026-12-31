---
id: T2-112
titulo: Plan: seguimientos de las PR #641 a #667
etapa: 2
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que pidió la sesión de revisión al leer las PR #641 a #667 y poner al día los registros.

## Criterio de aceptación

- Quedan cargadas T1-667 a T1-673, T1-676 y T1-677.
- `plan/revision-final.md` y `plan/handoff-cierre.md` están al día con lo integrado hasta esta PR.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs`, sin errores.

## Notas

- **Cambian cinco tareas que ya existían:** T1-649 suma un criterio, T1-625 espera a T1-673, y T1-290, T1-321 y T1-655 suman una nota.
- Ninguna deja de estar marcada para una persona ni cambia de módulo.
- T1-676 y T1-677 salen de partir T1-665 (PR #668): esta PR se integra antes que esa.
- El motivo de cierre nuevo de los avisos de operación va en otra PR, porque cambia el punto 6 del ADR 0024 y lo decide Lorenzo. T1-674 y T1-675 quedan reservadas para esa PR.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** media
- **Qué cambió:** se cargan nueve tareas. T1-673 avisa, antes de confirmar el acta de la red, qué queda afuera. T1-672 deja arreglar una estación cargada del otro lado de un límite. T1-668 hace que la línea de base de la red salga en la exportación sin datos reservados. T1-667 hace que los avisos diarios del STC y de tráfico no se pierdan. T1-669 y T1-671 completan el tope de espera de la auditoría. T1-670 hace que el teléfono reintente solo. T1-676 y T1-677 completan lo de los archivos de ambiente que quedan guardados sin nada que los nombre. Cambian T1-649, T1-625, T1-290, T1-321 y T1-655. No cambia código.
- **Por qué es sensible:** el acta de la red no se corrige después de confirmada, y es la prueba de en qué estado se recibió cada cosa (contrato 9.6.7).
- **Qué mirar:** ¿sabe quien carga la red recibida que todo va con vigencia desde el día de la toma de posesión o antes? ¿Están hechas T1-672 y T1-673 antes de ese día, T1-667 antes de producción, y T1-676 y T1-677 antes de cargar datos reales?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
