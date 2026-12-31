---
id: T1-663
titulo: Worker: un resto movido no cierra su aviso y un bloqueo no frena el worker
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-427, T1-640]
requisitos: []
requiere_humano: true
---

## Objetivo

[T1-427](T1-427-worker-un-resto-de-exportacion-que-no-se-puede-borrar-le-llega-a-una-persona.md) avisa cuando queda en el disco una carpeta de exportación que no se pudo borrar, y cierra el aviso cuando ya no está. Al probarla con discos reales, la revisión encontró casos en que el aviso se cierra con los datos todavía en el disco, o en que no hay aviso.

## Criterio de aceptación

- **Un resto renombrado o movido no cierra su aviso.** Antes de cerrarlo se busca su inodo en la carpeta temporal. Lo que no se pueda detectar así queda escrito como límite (test).
- `seLee` compara también el inodo de la carpeta, y no solo el dispositivo (test).
- **No se puede sacar el control del disco sin que algo falle:** `disco` es obligatorio en el tipo, o hay un test que pasa por `componerModulos`. Hoy, si se borra `disco: configuracion.disco`, no hay avisos y nadie lo nota.
- **Un bloqueo de la base no frena el worker** (tests):
  - Con la cabeza de la auditoría tomada, `iniciar()` no queda esperando sin límite, el trabajo termina fallido y se reintenta, y el apagado termina. [T1-640](T1-640-auditoria-prioridad-alta-tope-general-de-espera-de-la-cabeza.md) debería alcanzar: se comprueba.
  - El candado sobre `operacion.avisos` también tiene un tope.
  - La nota de [T1-427](T1-427-worker-un-resto-de-exportacion-que-no-se-puede-borrar-le-llega-a-una-persona.md) dice que, si el aviso no se puede guardar, «nada de eso cambia». Hoy no es cierto: la nota de cierre de esta tarea dice qué pasa.
- **Un resto de otro usuario del sistema avisa.** Hoy se saltea sin decir nada. No se borra (test).
- **La carpeta del id no se acepta si por un enlace termina dentro de `TMPDIR`:** se comparan las rutas reales (test).
- Un archivo del id con otro dueño no se da por seguro (test, falta hoy).
- Tests vistos en rojo antes, salvo el último, que cuida algo que ya anda.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md); Ley 25.326, art. 9
- `apps/worker/src/exportacion/avisosDeRestos.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- El resto de otro usuario viene de T1-221: es anterior a [T1-427](T1-427-worker-un-resto-de-exportacion-que-no-se-puede-borrar-le-llega-a-una-persona.md).
- Pedida por la sesión de revisión al leer la PR #649, 2026-12-30.
