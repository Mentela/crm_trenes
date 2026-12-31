---
id: T1-684
titulo: STC: una falla en una línea no corta los avisos de las demás
etapa: 1
modulo: modulos/stc
estado: lista
depende: [T1-667]
requisitos: []
requiere_humano: true
---

## Objetivo

Los avisos diarios se recorren línea por línea. Si una falla siempre, por ejemplo por un dato que la base rechaza, las que siguen no avisan, ni ese día ni los siguientes.

## Criterio de aceptación

- Cada línea corre aparte: si una falla, las demás avisan (test de la tarea entera, con una línea que la base rechaza de verdad).
- Vale para los tres recorridos: `avisarVencimientosDeLicencias` (`src/aplicacion/avisos.ts`) y los dos de `avisarLineasQueNoPuedenOperar` (`avisosDeLinea.ts`).
- Si falla la primera de las dos funciones, la segunda corre igual (`src/worker.ts`, con test).
- Al terminar se lanza lo que falló, para que el trabajo se reintente y quede en el log. El log dice qué línea fue, sin el mensaje de la base.
- El reintento no repite lo que ya salió (test).
- **Qué día es cada fecha.** En los avisos de línea, `avisadoEl` dice ser la fecha en que se emitió, pero en un reintento de otro día es la del día en que tenía que salir; en los de 90 y 30 días es la hora real. Las descripciones dicen qué es cada una, o salen las dos. El contrato dice a qué día corresponde `restanteDias`.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-004
- `modulos/stc/src/aplicacion/avisos.ts`, `avisosDeLinea.ts` y `src/worker.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Propuesta al hacer T1-667 (PR #676), 2026-12-31. Sale de leer el código: primero se reproduce.
- Ajustada el 2026-12-31 por [T2-116](T2-116-plan-seguimientos-de-las-pr-662-671-y-676.md): suma el criterio de las fechas (revisión de la PR #676).
