---
id: T1-685
titulo: Tráfico: una falla en una línea no corta los avisos de las demás
etapa: 1
modulo: modulos/trafico
estado: lista
depende: [T1-667]
requisitos: []
requiere_humano: true
---

## Objetivo

Los avisos diarios se recorren línea por línea. Si una falla siempre, por ejemplo por un dato que la base rechaza, las que siguen no avisan, ni ese día ni los siguientes.

## Criterio de aceptación

- Cada línea corre aparte: si una falla, las demás avisan (test de la tarea entera, con una línea que la base rechaza de verdad).
- Vale para `avisarComunicacionesPendientes` (`src/aplicacion/avisos.ts`).
- Al terminar se lanza lo que falló, para que el trabajo se reintente y quede en el log. El log dice qué línea fue, sin el mensaje de la base.
- El reintento no repite lo que ya salió (test).
- El contrato del aviso dice a qué día corresponde `restanteDias`: en un reintento de otro día no es el de hoy.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-004
- `modulos/trafico/src/aplicacion/avisos.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Propuesta al hacer T1-667 (PR #676), 2026-12-31. Sale de leer el código: primero se reproduce.
- Ajustada el 2026-12-31 por [T2-116](T2-116-plan-seguimientos-de-las-pr-662-671-y-676.md): suma el criterio de `restanteDias` (revisión de la PR #676).
