---
id: T1-570
titulo: Operación: avisos para quien opera el sistema, uno por problema
etapa: 1
modulo: plataforma/operacion
estado: lista
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Hoy ningún aviso le llega a la persona que opera el sistema. El [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md) decide guardarlos en un paquete nuevo y mostrarlos en la aplicación. Esta tarea hace el paquete.

## Criterio de aceptación

- Paquete `plataforma/operacion`, con su esquema `operacion` y su tabla `avisos`, como dicen el ADR 0024 y sus enmiendas: una función para dejar un aviso y otra para darlo por resuelto.
- Uno abierto por problema (tipo, disco y ruta). Verlo otra vez actualiza la última revisión y no crea otro, tampoco después de reiniciar.
- **Un disco no cierra los avisos de otro,** aunque los dos tengan configurado el mismo nombre de máquina. Con un test de ese caso.
- Una persona puede cerrar el de una máquina dada de baja, con un motivo de una lista cerrada. Queda quién y cuándo.
- `crm_worker` abre, actualiza y cierra; `crm_app` lee y escribe solo el cierre a mano; nadie borra. Tests con los dos roles.
- La máquina y la ruta quedan afuera de la exportación final, con y sin los reservados. La auditoría lleva el tipo y el id, sin la máquina ni la ruta. No se publica un evento.
- `SPEC.md` del paquete. `pnpm verificar` en verde.

## Fuentes

- [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md); ADR 0011 y 0018; Ley 25.326, art. 9.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Recomendada por la sesión de revisión en la PR #580, 2026-12-28, y decidida por Lorenzo al integrar la de T1-577. Va después de las tareas de prioridad alta.
