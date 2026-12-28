---
id: T1-540
titulo: Worker: la cola de las tareas programadas no guarda el mensaje del error
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-512, T1-537]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Cuando falla una tarea programada (`apps/worker/src/tareas.ts`), pg-boss guarda el error entero en `pgboss.job.output`. Un error de la base puede citar el nombre o el documento de una persona. [T1-512](T1-512-worker-el-motivo-de-una-exportacion-fallida-no-lleva-el-mensaje-del-error.md) lo resolvió para los trabajos a demanda. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Cuando una tarea programada falla, lo que se le lanza a pg-boss lleva la clase y el código del error con `codigoDelError` de `@crm/nucleo` (T1-537), sin el mensaje, el detalle ni el error original. `pgboss.job.output` no lleva nada más.
- El error entero queda en el log en cada intento fallido, con el nombre y el id del trabajo.
- Los reintentos y los estados no cambian.
- Test con PostgreSQL: una falla de la base que cita el nombre de una persona no aparece en ninguna tabla, tampoco en las de pg-boss, y sí en el log.
- `pnpm verificar` en verde.
- `apps/worker` deja su copia de `codigoDelError` y usa la de `@crm/nucleo`; los tests de T1-512 pasan sin aflojar ninguno.

## Fuentes

- Ley 25.326, art. 4; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- No va a la auditoría ni a la exportación final, y pg-boss borra los trabajos terminados a los 7 días.
- Pedida por la sesión de revisión en la PR #550, 2026-12-28.
