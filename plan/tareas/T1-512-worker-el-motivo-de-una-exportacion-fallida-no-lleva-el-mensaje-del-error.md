---
id: T1-512
titulo: Worker: el motivo de una exportación fallida no lleva el mensaje del error
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-504]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Cuando una exportación agota los reintentos, `motivoDe` (`src/exportacion/exportacionCompleta.ts`) guarda el mensaje del error en el pedido y en la auditoría. Un error de la base puede citar un valor, y de la auditoría no se puede sacar ([T1-504](T1-504-exportacion-clasificar-los-textos-escritos-a-mano-que-quedan-en-la-auditoria.md)). **Tiene que estar antes de la primera exportación con datos reales.**

## Criterio de aceptación

- El motivo guardado lleva el tipo o el código del error y un texto fijo. El mensaje completo queda solo en el registro técnico del worker (el log).
- Un test provoca un error de la base que cita un valor y comprueba que el valor no está en el pedido, en la auditoría ni en los eventos.
- La nota dice a dónde va el log del worker y si sale del equipo.
- Los asserts existentes no se aflojan. Si uno exige el mensaje completo en el motivo, la nota dice qué exigía y qué exige. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 4; técnico 9.2.6; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad media:** decide qué queda para siempre en la auditoría.
- Orden: prioridad baja.
- Pedida por la sesión de revisión en la PR #525, 2026-12-25.
