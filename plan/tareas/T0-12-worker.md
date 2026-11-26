---
id: T0-12
titulo: Worker: proceso pg-boss y despachador del outbox
etapa: 0
modulo: apps/worker
estado: hecha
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

### Qué se hizo

- `apps/worker` (`@crm/worker`): `configuracion.ts`, `log.ts` (pino, `proceso: "worker"`), `tareas.ts`, `worker.ts`, `apagado.ts`, `registro.ts` y `principal.ts`. Scripts `dev` (`tsx watch`), `start` y `typecheck`.
- Configuración: `DATABASE_URL` (obligatoria en producción; en desarrollo cae en la base de `docker compose`), `WORKER_DESPACHO_MS` (1000), `WORKER_SONDEO_S` (2), `WORKER_CRON_S` (30, entre 1 y 45, el límite de pg-boss), `WORKER_APAGADO_MS` (30000) y `LOG_LEVEL` (info). Junta todos los errores en un mensaje y nunca muestra el valor de una variable (la URL lleva la clave).
- Arranque: pool propio, `migrarMonorepo` (con el lock de sesión del migrador: la API y otro worker pueden arrancar a la vez), pg-boss con `schedule` y `supervise`, `crearDespachador` de `@crm/eventos` con los suscriptores del registro y las tareas. Si algo falla, cierra lo que alcanzó a abrir.
- Tareas programadas: cada una es una cola `singleton` de pg-boss más un `schedule` en su zona horaria. Se validan al crear el worker (nombre `<modulo>.<proposito>`, sin repetidas, zona existente y cron legible por el mismo intérprete de pg-boss). Al arrancar se quita el cron de las tareas que ya no están registradas. `ejecutarAhora(nombre)` encola una tarea fuera de su cron.
- Apagado prolijo: primero el despachador (deja de barrer y espera sus handlers), después `boss.stop({ graceful: true })` y el pool, todo con un tope de `WORKER_APAGADO_MS`; lo que no termina a tiempo vuelve a la cola (los handlers son idempotentes). SIGTERM y SIGINT lo disparan; una segunda señal sale con 1. Una señal durante el arranque espera a que termine para no dejar pg-boss abierto.
- Tests (26 del worker, contra bases efímeras y pg-boss real): `worker.test.ts` (despacho a los handlers; **dos workers simultáneos corren una sola vez una tarea de cron a un segundo exacto**, con una sola ocurrencia vencida en toda la prueba y cinco segundos más de pasadas del cron de las dos instancias; una tarea larga encolada dos veces nunca corre en paralelo, verificado también al revés: con política `standard` el test falla; **el apagado termina el handler del outbox y la tarea en curso** y confirma su efecto; arranque interrumpido; cron huérfano; validaciones), `principal.test.ts` (**el proceso real arranca contra el PostgreSQL de `docker compose`**, migra y avisa `worker iniciado`; en producción sin `DATABASE_URL` sale con 1), `apagado.test.ts` y `configuracion.test.ts`.
- `pnpm --filter @crm/worker dev` probado a mano contra la base de la tarea (`DATABASE_URL=…/crm_t0_12`): migra y queda `worker iniciado`.
- `pnpm verificar` en verde contra `crm_t0_12` (32 archivos, 350 tests, ya con T0-16 integrada). No hay pantallas: no aplica e2e. Revisión propia del diff (sin subagentes revisores en esta corrida): se corrigió la carrera de una señal durante el arranque.

### Para validar con una persona o resolver en otra tarea

- El tipo `TareaProgramada` vive en `apps/worker` y ningún paquete puede importar una app: cuando el primer módulo declare una tarea, conviene moverlo a la plataforma (por ejemplo a `@crm/eventos`, junto a `Suscriptor`). Es otra tarea porque toca otro paquete.
- `despachador.detener()` de `@crm/eventos` no espera un barrido del outbox que esté en curso (solo apaga el temporizador y los workers de sus colas): si coincide con el apagado, ese barrido termina su transacción pero el siguiente intento falla contra el pool cerrado y queda como error en el log. Inofensivo (el evento se vuelve a tomar al arrancar), pero conviene que `detener()` espere el barrido: tarea para `plataforma/eventos`.
- Quitar al arrancar el cron de las tareas no registradas asume una sola versión del worker a la vez (ADR 0008). Con despliegues escalonados, un worker viejo quitaría el cron de una tarea nueva hasta que el nuevo vuelva a arrancar.
- El worker no expone salud ni métricas; el apagado con SIGTERM real no se puede probar en Windows (las señales no se entregan), por eso se prueba con un emisor de eventos y en el proceso real solo el arranque. Salud y métricas: T0-14.
- `.env.example` no existe en el repo; las variables del worker quedan documentadas en `configuracion.ts` y acá.
- En una corrida de `pnpm verificar` falló `REQ-PLA-002: crear y borrar una base desde la plantilla tarda menos de 1 s` (`plataforma/db/src/plantilla.test.ts`, de T0-16): midió 1,7 s con la máquina cargada por varios agentes sobre el mismo PostgreSQL. Pasó solo y en la corrida completa siguiente. Es un test de tiempo sensible a la carga: lo dejo anotado para `plataforma/db`, no se tocó.
