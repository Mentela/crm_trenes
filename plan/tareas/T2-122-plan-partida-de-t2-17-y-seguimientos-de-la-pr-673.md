---
id: T2-122
titulo: Plan: partida de T2-17 y seguimientos de la PR #673
etapa: 2
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Partir T2-17, que no entraba en una PR legible, y poner al día los registros.

## Criterio de aceptación

- Quedan cargadas T2-119, T2-120 y T2-121. T2-17 espera a T2-119 y conserva sus tres requisitos.
- Ninguna tarea que espera a T2-17 se libera antes.
- `plan/revision-final.md` y `plan/handoff-cierre.md` están al día con lo integrado hasta esta PR.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs`, sin errores.

## Notas

- **Cambian seis tareas que ya existían:** T2-17 espera a T2-119 y dice qué se cumple ahí, sin borrar ningún criterio; T2-21 y T2-66 esperan a T2-121; T1-670, T1-673 y T1-676 suman un criterio cada una.
- Entra antes que la PR de T2-119. Ninguna tarea deja de estar marcada para una persona ni cambia de módulo.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** el control de los operadores se parte en cuatro. T2-119 lleva sus condiciones y el material rodante; T2-17 sigue con la verificación antes de la marcha y la inmovilización; T2-120 conecta la carga de papeles y T2-121, los avisos de vencimiento. T2-21 y T2-66 esperan a T2-121. Además, T1-670 aparta un envío del teléfono que siempre falla, T1-673 dice por qué una estación queda sin ubicar y T1-676 fija dónde se controlan los números. No cambia código.
- **Por qué es sensible:** de estas tareas sale si un tren de otro operador puede circular (contrato 7.2.6; anexo IV 5.2).
- **Qué mirar:** ¿están hechas T2-119, T2-17, T2-120 y T2-121 antes de decidir con la aptitud de un operador? ¿Está hecha T2-121 antes que T2-21 y T2-66? ¿Están hechas T1-670 y T1-676 antes de cargar datos reales, y T1-673 antes de la toma de posesión?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
