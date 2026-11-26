---
id: T0-12
titulo: Worker: proceso pg-boss y despachador del outbox
etapa: 0
modulo: apps/worker
estado: en-curso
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

### Plan (variante autónoma: este archivo es la spec)

App `@crm/worker` en `apps/worker`. Depende de `@crm/db`, `@crm/eventos`, `pg-boss` 12.38.1 (la misma que `@crm/eventos`) y `pino` (logs JSON, como Fastify). Sin requisitos propios: los tests nombran el criterio en el título.

1. `src/configuracion.ts`: lee el entorno y falla con un mensaje claro. `DATABASE_URL` es obligatoria en producción; en desarrollo, sin ella, usa la base de `docker compose` (`postgres://crm:crm@localhost:5432/crm`), así `pnpm --filter @crm/worker dev` corre sin más. Intervalos del despacho, del sondeo, del cron de pg-boss y la espera máxima del apagado, validados.
2. `src/tareas.ts`: tipo `TareaProgramada = { nombre, cron, zonaHoraria?, manejar(contexto) }` (nombre `<modulo>.<proposito>`, como un `Suscriptor`; zona por defecto America/Argentina/Buenos_Aires). Cada tarea es una cola de pg-boss con política `singleton` (nunca dos ejecuciones a la vez) y un `schedule` de pg-boss: el cron de pg-boss reclama cada pasada con un lock en la base y archiva cada ocurrencia con un `singletonKey` por minuto, así dos workers no duplican una ocurrencia. Al arrancar se quitan los schedules de tareas que ya no están registradas.
3. `src/worker.ts`: `crearWorker({ configuración, suscriptores, tareas, log })` con `iniciar()` (pool, migraciones del monorepo con el lock del migrador, pg-boss con `schedule` y `supervise`, despachador del outbox de `@crm/eventos`, tareas), `ejecutarAhora(nombre)` (encola una tarea fuera de su cron) y `detener()` (apagado prolijo: deja de despachar, espera el trabajo en curso de las colas y de las tareas con `boss.stop({ graceful })` hasta el tope configurado, y cierra el pool).
4. `src/apagado.ts`: `instalarApagado()` escucha SIGTERM y SIGINT una sola vez: llama a `detener()` y sale con 0 (o 1 si falla); una segunda señal fuerza la salida.
5. `src/registro.ts`: donde cada módulo suma sus `Suscriptor` y `TareaProgramada` (hoy vacío: todavía no hay módulos). `src/principal.ts`: el proceso.
6. Tests primero, por criterio, contra bases efímeras reales (`crearBaseDePrueba`) y pg-boss real: dos workers sobre la misma base con una tarea de cron a un segundo exacto (una ocurrencia por hora, sin ambigüedad de ventana) corren la tarea una sola vez; detener a mitad de un handler del outbox y de una tarea espera a que termine y confirme; el proceso real (`principal.ts`) arranca contra una base de `docker compose`; señales con un emisor de prueba; configuración.

Fuera de alcance: chequeo de salud HTTP del worker y métricas (T0-14), y mover el tipo `TareaProgramada` a la plataforma (ver abajo).
