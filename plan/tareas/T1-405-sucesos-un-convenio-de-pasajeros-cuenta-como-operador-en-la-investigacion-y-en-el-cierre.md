---
id: T1-405
titulo: Sucesos: un convenio de pasajeros cuenta como operador en la investigación y en el cierre
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-384]
requisitos: [REQ-SUC-012, REQ-SUC-028]
requiere_humano: true
---

## Objetivo

Si hubo un operador lo dice solo el expediente (`con_operador`). Un suceso vinculado a un convenio de pasajeros, con el expediente «sin operador», puede concluir su investigación y cerrarse sin informe conjunto.

## Criterio de aceptación

- Hay operador si lo dice el expediente **o** si el suceso está vinculado a un convenio de pasajeros. Una sola función lo decide y la usan la situación de la investigación y la regla de cierre.
- Un suceso con vínculo y expediente «sin operador» no concluye ni se cierra sin el informe conjunto. Un test por regla.
- Los sucesos ya cerrados no se reabren. La PR dice qué muestran.
- El tablero y el filtro dan lo mismo que el detalle. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- PETG 8.3.6; contrato 7.6.4; REQ-SUC-012 y REQ-SUC-028 ([plan/requisitos/SUC.md](../requisitos/SUC.md)).

## Notas

- **Sensible:** cambia cuándo se puede cerrar un suceso. Lo decidió la sesión de revisión en la PR #425, 2026-12-24.
