---
id: T1-62
titulo: Worker: registro por fábricas, composición y suscriptores y tareas de los módulos de la etapa 1
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-60]
requisitos: []
requiere_humano: false
---

## Objetivo

Cambiar el registro fijo de `apps/worker/src/registro.ts` a fábricas que reciben sus puertos, crear `apps/worker/src/composicion.ts` y registrar `suscriptores` y `tareas` de red ferroviaria, sucesos, bienes, ambiente, peaje y acceso (ADR 0009 §2).

## Criterio de aceptación

- `composicion.ts` arma `crearConsultasDeRed()` y lo pasa a las fábricas que lo piden.
- Los nombres de tarea son únicos (`validarTareas`) y un test de arranque verifica que cada módulo registra sus listas.
- Una tarea o suscriptor que un módulo agregue después queda registrado sin tocar el worker (test con la lista del módulo).

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2
- [ADR 0003](../../docs/adr/0003-eventos-outbox-pg-boss.md)
- `apps/worker/src/registro.ts` y `apps/worker/src/tareas.ts`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
