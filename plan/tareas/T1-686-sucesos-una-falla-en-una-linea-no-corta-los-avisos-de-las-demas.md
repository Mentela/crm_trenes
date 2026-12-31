---
id: T1-686
titulo: Sucesos: una falla en una línea no corta los avisos de las demás
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-667]
requisitos: []
requiere_humano: true
---

## Objetivo

Los avisos diarios se recorren línea por línea. Si una falla siempre, por ejemplo por un dato que la base rechaza, las que siguen no avisan, ni ese día ni los siguientes.

## Criterio de aceptación

- Cada línea corre aparte: si una falla, las demás avisan (test de la tarea entera, con una línea que la base rechaza de verdad).
- Vale para `avisarRelojesDelPlan` (`src/aplicacion/alertas.ts`), `avisarPartesSinEnviar` y `avisarRemisionDelRegistro` (`alertasDeRemision.ts`).
- Al terminar se lanza lo que falló, para que el trabajo se reintente y quede en el log. El log dice qué línea fue, sin el mensaje de la base.
- El reintento no repite lo que ya salió (test).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-004
- `modulos/sucesos/src/aplicacion/alertas.ts` y `alertasDeRemision.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- Propuesta al hacer T1-667 (PR #676), 2026-12-31. Sale de leer el código: primero se reproduce.
