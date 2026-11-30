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
- **Pendiente de una persona** (archivos de control, no hay tarea automática para esto): crear en `infra/`, `docker-compose.yml` y CI el rol `crm_exportacion` (`LOGIN`, sin `CREATEROLE` ni membresías) y su credencial `DATABASE_URL_EXPORTACION`, que solo recibe el worker; y en producción, quien administra la base gestionada. Mientras tanto los tests usan el rol con clave de prueba de T1-124.
- Esta PR reemplaza a la #127, que solo traía el ADR en Propuesta y T1-61 bloqueada.
- Revisión de la PR #143: T1-124 deja de pedir «una migración de plataforma» (correría antes que los otros esquemas y no alcanza `auditoria`) y pasa a un paso del migrador posterior a todas las fuentes, con grants explícitos en `auditoria` y tests sobre el monorepo migrado (el ADR 0015 se precisó igual). T1-126 lee con `crm_exportacion` y escribe y audita con `crm_app`, payload `{ pedidoId }` validado, `incluirReservados: true` y una clave por intento. T1-61 reescribe sus criterios para la opción A (pedido, estado, descarga). T1-125 suma el borrado de la versión y el aislamiento del almacén. Queda para el orquestador una tarea nueva con la tabla del pedido de exportación y el contrato del trabajo, de la que dependan T1-126 y T1-61.
- Revisión de la PR #143 (segunda vuelta): T1-126 y T1-61 pasan a `bloqueada` hasta que exista esa tarea (dónde vive la tabla del pedido lo decide una persona; el ADR 0015 ahora lo dice explícito en vez de «queda por definir»). T1-124 deja de permitir el privilegio por defecto global y suma un test sobre `pg_default_acl`. T1-61 suma la autorización de la ruta de estado (rol y dueño del pedido). Quedan anotados en T1-126, para tareas de `plataforma/db` o `plataforma/auditoria`, la foto compartida entre exportación y verificación de la cadena y la exclusión de credenciales.
- Revisión de la PR #143 (tercera vuelta): ADR 0016 en `Propuesta` (dónde viven la tabla del pedido y el contrato del trabajo; recomienda un módulo nuevo `modulos/exportacion`), y T1-61 y T1-126 siguen `bloqueada` hasta que se acepte. Tarea nueva T1-127 (`plataforma/db`): exportar dentro de una transacción del llamador y columnas de credenciales siempre excluidas; T1-126 depende de ella y suma a su criterio la foto compartida entre exportación y verificación, la huella de la cabeza verificada en el manifiesto y `eventos.suscripciones.secreto` fuera del archivo, con test. T1-61 suma el control de cuatro ojos (pendiente de revisar en `plan/decisiones.md`). T1-124 pide el rol `LOGIN` con clave de prueba. `plan/decisiones.md` registra el ADR 0015, la exclusión de credenciales y el pendiente de cuatro ojos.
