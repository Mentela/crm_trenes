---
id: T1-249
titulo: Worker: pg-boss sin migrar al arrancar en producción y arranque de punta a punta con la credencial del worker
etapa: 1
modulo: apps/worker
estado: bloqueada
depende: [T1-248]
requisitos: [REQ-PLA-004]
requiere_humano: true
---

## Objetivo

Parte de `apps/worker` del pedido de la sesión de revisión del 2026-12-09 (`plan/decisiones.md`, «Aceptadas por delegación», fila «Permisos del despachador y de pg-boss para el worker»): un módulo por tarea, así que lo que toca la composición del worker sale de T1-248 (`plataforma/eventos`).

Hoy `arrancar` (`apps/worker/src/worker.ts`, líneas 84 a 99) crea pg-boss con las opciones por omisión, que instalan o migran el esquema `pgboss` al arrancar (`migrate: true`, `createSchema: true`: pg-boss 12.38.1, `dist/attorney.js`, líneas 414 y 415), y el rol que atiende no tiene CREATE (ADR 0011). Por eso el test de arranque en producción con el esquema al día usa la credencial de administración de la base de prueba (Notas de T0-41).

## Criterio de aceptación

- En producción (`NODE_ENV=production`), pg-boss arranca con `migrate: false` (la instalación y las actualizaciones las hace el migrador, T1-248, opción ii del [ADR 0018](../../docs/adr/0018-rol-de-base-del-worker-y-esquema-de-pg-boss.md)). Si el esquema de pg-boss falta o no está en la versión que espera la librería, el worker no arranca y el mensaje dice que hay que correr `pnpm --filter @crm/db db:migrar` con `DATABASE_URL_MIGRACION`, como `EsquemaDesactualizado` (T0-41). Fuera de producción sigue arrancando sin pasos extra (la migración de desarrollo de T0-41 ya instala pg-boss con la de T1-248).
- El worker usa la credencial que decida el ADR 0018 (`crm_worker` en `DATABASE_URL` si se acepta B; `crm_app` si A) y no la de administración ni la del migrador; si `configuracion.ts` necesita cambiar para eso, se cambia aquí.
- Tests (REQ-PLA-004 y REQ-PLA-003 en el título, según cubran):
  - `worker.test.ts`: el arranque completo en producción con el esquema migrado por `crm_migrador` y la credencial del worker (reemplaza el uso de la credencial de administración que anotó T0-41, con el motivo en Notas: cambia la premisa, no se afloja lo que afirma); un evento publicado como `crm_app` llega a un suscriptor registrado y a un trabajo de `trabajos.ts`; el apagado no deja conexiones;
  - producción con pg-boss sin instalar: no arranca, con el mensaje de arriba, y no crea el esquema `pgboss`;
  - las tareas programadas y las colas de trabajos (`tareas.ts`, `trabajos.ts`: `createQueue` sin `partition`) se registran con la credencial del worker.
- Los tests existentes de `apps/worker` siguen pasando sin aflojarse.
- `pnpm verificar` pasa.

## Fuentes

- Notas de T0-41 («Pendiente fuera de `apps/worker`»: pg-boss en producción como `crm_app`); Notas de T1-227 en `origin/tarea/T1-227` (`3a4055a`).
- REQ-PLA-004; ADR 0003, ADR 0011, [ADR 0018](../../docs/adr/0018-rol-de-base-del-worker-y-esquema-de-pg-boss.md) (Propuesta).
- Verificado contra `origin/tarea/T1-243` (`49cd8ce`): `apps/worker/src/worker.ts` (`arrancar`, líneas 84 a 99), `apps/worker/src/esquema.ts`, `apps/worker/src/tareas.ts` (línea 87) y `apps/worker/src/trabajos.ts` (línea 165), que crean colas sin `partition`; pg-boss 12.38.1, `dist/index.js` (líneas 211 a 216: con `migrate: false` solo `check()`).

## Notas

- Creada por T1-243 (2026-12-09). **Humana**: depende de T1-248 (humana) y cambia con qué credencial atiende el worker en producción (ADR 0011). **Bloqueada** hasta que se decida el ADR 0018; al aceptarlo pasa a `lista` (sigue esperando a T1-248 por `depende`).
- No toca `infra/`, `docker-compose.yml`, CI ni el despliegue (archivos de control): crear el rol y su credencial, y pasarle al worker su `DATABASE_URL`, lo hace una persona.
