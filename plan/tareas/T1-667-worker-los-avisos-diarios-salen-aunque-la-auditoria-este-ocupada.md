---
id: T1-667
titulo: Worker: los avisos diarios salen aunque la auditoría esté ocupada
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-640]
requisitos: []
requiere_humano: true
---

## Objetivo

Los avisos de plazos del STC y de tráfico salen una vez por día. Si la auditoría está ocupada unos 14 segundos a esa hora, los tres intentos se agotan seguidos y ese día no sale ninguno (probado con pg-boss real en la revisión de la PR #641). Son plazos ante la CNRT y el Concedente.

## Criterio de aceptación

- **Las tareas de una vez por día reintentan con una espera que crece, hasta por lo menos una hora** (test con la cabeza de la auditoría tomada de verdad: se libera y el aviso sale).
- El reintento conserva la fecha del día en que el aviso tenía que salir, aunque caiga al día siguiente (test).
- Un reintento no repite los avisos que ya salieron (test).
- Una falla en una línea no corta las demás. Si para eso hay que cambiar un módulo, se dice en la nota y va en una tarea de cada uno.
- Un intento agotado queda en el log, como hoy.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.2.1 inc. 7 y 7.7.2; anexo IV 5.5
- `apps/worker/src/tareas.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Pedida por la sesión de revisión al leer la PR #641, 2026-12-31.
