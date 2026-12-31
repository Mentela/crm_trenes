---
id: T2-116
titulo: Plan: seguimientos de las PR #662, #671 y #676
etapa: 2
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que pidió la sesión de revisión al leer las PR #662 y #676, y poner al día los registros.

## Criterio de aceptación

- Quedan cargadas T1-689, T1-690, T2-117 (con prioridad alta) y T2-118.
- `plan/revision-final.md` y `plan/handoff-cierre.md` están al día con lo integrado hasta esta PR.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs`, sin errores.

## Notas

- **Cambian siete tareas que ya existían:** T1-657 espera a T1-689; T1-684, T1-685, T1-688, T2-48, T2-89 y T2-110 suman criterios. T2-48 y T2-89 esperan además a T2-118, y T2-89 y T2-110, a T2-09.
- Ninguna deja de estar marcada para una persona ni cambia de módulo.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** se carga T2-117: cuando cambia la vía, los horarios de trenes que dejan de cumplir quedan a la vista, y los corrige la concesionaria. T2-118 permite corregir un horario cargado con el tipo de tren equivocado y descartar uno de pasajeros, y va antes de conectar las rutas. T2-110 suma dos textos de los surcos. T1-689 y T1-690 avisan a quien opera el sistema que una tarea diaria no corrió, y T1-657 espera a la primera. T1-684, T1-685 y T1-688 suman qué fecha lleva un aviso que sale otro día y que también salga lo de hoy. T2-48 compara la red real con la de los tests. T2-89 suma los surcos al control de recursos y del modo degradado. No cambia código.
- **Por qué es sensible:** un horario medido contra una vía que después cambió puede pedir más velocidad que la permitida. Los avisos diarios anticipan el vencimiento de licencias y plazos ante la CNRT.
- **Qué mirar:** ¿están hechas T2-117 antes de usar los surcos con trenes reales y T2-118 antes de conectar las rutas? ¿Están hechas T1-684, T1-685, T1-688, T1-689 y T1-690 antes de producción? ¿Está hecha T2-48 antes de que tráfico use la red real, y T2-89 antes de usar la toma de posesión?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
