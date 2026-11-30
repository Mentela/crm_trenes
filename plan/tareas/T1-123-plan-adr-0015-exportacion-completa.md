---
id: T1-123
titulo: Plan: ADR 0015 aceptado (exportación completa) y sus tareas
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Registrar la decisión de Lorenzo sobre el ADR 0015 (opción A) y cargar las tareas de sus consecuencias, para desbloquear T1-61.

## Criterio de aceptación

- El ADR 0015 pasa a `Aceptada`, opción A.
- Tareas nuevas: T1-124 (`plataforma/db`), T1-125 (`plataforma/archivos`) y T1-126 (`apps/worker`).
- T1-61 pasa a depender de T1-103 y T1-126.
- `pnpm tareas` y `pnpm trazabilidad` pasan.

## Fuentes

- [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); PR #127 (T1-61 bloqueada).

## Notas

- Creada por la sesión del orquestador el 2026-11-30. La decisión la comunicó la sesión de revisión de parte de Lorenzo; queda firme al integrar esta PR.
- Queda para una persona, porque son archivos de control: crear en `infra/`, `docker-compose.yml` y CI el rol `crm_exportacion` y su credencial `DATABASE_URL_EXPORTACION`.
- Esta PR reemplaza a la #127, que solo traía el ADR en Propuesta y T1-61 bloqueada.
