---
id: T1-427
titulo: Worker: un resto de exportación que no se puede borrar le llega a una persona
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-411]
requisitos: []
requiere_humano: true
---

## Objetivo

Cada worker borra los restos de exportaciones cortadas al arrancar y cada media hora ([T1-411](T1-411-worker-prioridad-alta-los-restos-de-la-exportacion-se-borran-tambien-sin-reiniciar.md)). Si no puede borrar uno, queda un trabajo `failed` en la cola `exportacion.completa.limpiar-restos` y una línea en el log. Nadie recibe un aviso, y son datos personales en claro.

## Criterio de aceptación

- Un resto que no se puede borrar produce un aviso a quien opera el sistema: uno por resto, no uno por vuelta.
- Cuando el resto deja de estar, sale otro aviso que lo da por resuelto.
- Reiniciar el worker no repite los avisos ya dados. Dos workers no dan por resuelto el resto del otro.
- El aviso dice la máquina, la ruta y el código del error. Nunca el contenido.
- También avisa si no se puede leer la carpeta temporal.
- Hoy no hay ningún canal para avisarle a quien opera. Si hace falta uno nuevo, se escribe un ADR en `Propuesta` y la tarea queda `bloqueada`.
- `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 9; técnico 9.2.6.

## Notas

- **Sensible:** datos personales en claro en el disco. Prioridad media.
- Pedida por la sesión de revisión en la PR #444, 2026-12-24. No es condición del primer despliegue mientras se cumpla la revisión diaria de esa cola: [handoff](../handoff-cierre.md), sección c.
