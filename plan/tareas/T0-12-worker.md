---
id: T0-12
titulo: Worker: proceso pg-boss y despachador del outbox
etapa: 0
modulo: apps/worker
estado: lista
depende: [T0-04]
requisitos: []
requiere_humano: false
---

## Objetivo

App `apps/worker`: proceso que levanta pg-boss, registra los handlers de cada módulo y corre el despachador del outbox y las tareas programadas con lock (sin duplicar si hay dos instancias).

## Criterio de aceptación

- Dos workers simultáneos no duplican una tarea programada
- Apagado prolijo: termina el job en curso
- `pnpm --filter @crm/worker dev` corre contra `docker compose`

## Fuentes

- docs/adr/0003 y 0008

## Notas

- (sin notas)
