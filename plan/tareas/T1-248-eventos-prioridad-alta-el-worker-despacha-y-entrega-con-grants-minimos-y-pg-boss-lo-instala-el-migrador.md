---
id: T1-248
titulo: Eventos, prioridad alta: el worker despacha y entrega con grants mínimos y el esquema de pg-boss lo instala el migrador
etapa: 1
modulo: plataforma/eventos
estado: bloqueada
depende: [T1-227]
requisitos: [REQ-PLA-004]
requiere_humano: true
---

## Objetivo

Pedido de la sesión de revisión del 2026-12-09, decidido por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Permisos del despachador y de pg-boss para el worker»), a partir de la corrección de la revisión de la PR #249 (T1-227).

Desde T0-41 (hecha) el worker de producción atiende con `DATABASE_URL` = `crm_app` (`apps/worker/src/worker.ts`, `arrancar`, líneas 84 a 99: un único pool y pg-boss con esa URL; `apps/worker/src/esquema.ts`; Notas de T0-41, «Pendiente fuera de `apps/worker`»). Con T1-227 `crm_app` publica (solo INSERT en `eventos.outbox`), pero el despachador no puede leer ni marcar el outbox ni tocar `recepciones`, `suscripciones` ni `entregas` (casos 42501 de `plataforma/eventos/src/permisos.test.ts` y Notas de T1-227, «Corregido en la revisión de la PR #249», en `origin/tarea/T1-227`, `3a4055a`), y `boss.start()` falla antes porque pg-boss instala su esquema al arrancar y `crm_app` no tiene CREATE en la base. En producción ningún evento llega a sus suscriptores ni a los webhooks (REQ-PLA-004; técnico 9.2.1 inc. 4 y 9.3.1; ADR 0003).

**Rol del worker:** lo decide el [ADR 0018](../../docs/adr/0018-rol-de-base-del-worker-y-esquema-de-pg-boss.md) (Propuesta). Abajo, «el rol del worker» es `crm_worker` si se acepta la opción B (recomendada; entonces esta tarea depende además de la de `plataforma/db` que da el rol en las bases de prueba) o `crm_app` si se acepta la A. La instalación de pg-boss sigue la opción que elija el mismo ADR (recomendada: ii).

## Criterio de aceptación

- **Migración nueva** en `plataforma/eventos/db/migraciones/` (las aplicadas no se editan), con grants explícitos y mínimos al rol del worker (ADR 0011: sin `otorgar_por_defecto_a_app` ni `alter default privileges`; `otorgar_a_app` no acepta columnas, así que los grants por columna van con `grant … (columnas) on … to …` explícito y un comentario que lo dice). Lo que hace hoy el despachador (`plataforma/eventos/src/despachador.ts`) y nada más; si un caso de PostgreSQL pide algo distinto, el test lo muestra y se anota en Notas:
  - `eventos.outbox` (`despacharOutbox`, líneas 244 a 294; `procesarInterno`, líneas 310 a 314; `entregar`, líneas 318 a 337): SELECT sobre las columnas que lee (`seq`, `id`, `tipo`, `version`, `ocurrido`, `datos`, `reservados`, `despachado_en`) y UPDATE **solo** sobre `despachado_en` (también alcanza para el `for update skip locked`, que pide UPDATE sobre alguna columna). Ni INSERT nuevo (el rol del worker publica como `crm_app` si es miembro; si es `crm_app`, ya lo tiene por T1-227), ni DELETE, ni TRUNCATE.
  - `eventos.recepciones` (`procesarInterno`, líneas 303 a 309): INSERT y el SELECT de columna que pidan el `on conflict do nothing` y el `returning evento_id`. Ni UPDATE ni DELETE.
  - `eventos.suscripciones` (líneas 258 a 262 y 323 a 336): solo SELECT sobre `id`, `tipos`, `activa`, `url` y `secreto`. Nada de escritura: `crearSuscripcion` y `cambiarActividad` (`src/suscripciones.ts`) no los llama el worker (hoy no los llama ninguna app).
  - `eventos.entregas` (líneas 273 a 278, 323 a 337 y 398 a 404): INSERT sobre `id`, `suscripcion_id` y `evento_id`; SELECT sobre las columnas que leen el `returning`, el `on conflict` y `entregar` (`id`, `estado`, `intentos`, `ultimo_codigo`, `suscripcion_id`, `evento_id`); UPDATE **solo** sobre `estado`, `intentos`, `ultimo_codigo`, `ultimo_error` y `actualizada_en`. Ni DELETE ni TRUNCATE.
  - Sin nada sobre la secuencia de `outbox.seq` (el despachador no inserta en el outbox).
- **Esquema de pg-boss** (opción ii del ADR 0018, la conservadora): lo instala `crm_migrador` con una migración de este paquete que lleva el SQL que genera la CLI de pg-boss para la versión fijada en `package.json` (12.38.1: `pg-boss plans create`, con las migraciones asíncronas en línea), con un comentario que dice cómo regenerarlo y que cada actualización de pg-boss suma una migración con `pg-boss plans migrate`. En la misma migración, al rol del worker: USAGE sobre `pgboss` (nunca CREATE), y el DML y el EXECUTE que pg-boss usa con `migrate: false`, `schedule: true` y `supervise: true` (lo que pasa `worker.ts`), tabla por tabla y función por función, sin privilegios por defecto. Sin colas con `partition` ni `persistQueueStats` (crean tablas en tiempo de ejecución: `dist/plans.js`, líneas 1083 y 1921 a 1946); si un test muestra que pg-boss igual necesita DDL en tiempo de ejecución, se para y se anota para el ADR. Un test comprueba que la versión del SQL migrado es la que espera la librería (`new PgBoss({ migrate: false }).start()` como el rol del worker no falla con «pg-boss is not installed» ni «requires migrations»). Si el ADR elige la opción iii, este punto se reduce a los grants y lo anota en Notas.
- **Test de punta a punta como el rol del worker** (`plataforma/eventos/src/`, REQ-PLA-004 en el título), contra una base migrada con `base.migrar()` (`crm_migrador`), sin la credencial dueña en ningún paso salvo para leer el resultado:
  - un caso de uso publica con `publicar` dentro de `enTransaccion` como `crm_app`;
  - `crearDespachador` con un pool y un pg-boss (`migrate: false`) del rol del worker despacha: el handler interno corre una vez y escribe en su tabla de prueba en la misma transacción que la recepción, y la entrega externa llega firmada (HMAC) a un receptor HTTP local (`permitirHttp`, `permitirRedPrivada`), queda `entregada` y el outbox queda con `despachado_en`;
  - un receptor que responde 503 deja la entrega `pendiente` con `intentos` 1 y el reintento la completa.
- **Test de catálogo** de que no hay más permisos: para el rol del worker, `information_schema.column_privileges` y `has_table_privilege`/`has_column_privilege` sobre cada tabla de `eventos` dan exactamente lo de arriba (lista cerrada en el test: una columna o un privilegio de más lo hace fallar); ningún DELETE ni TRUNCATE en `eventos`; `has_schema_privilege(…, 'pgboss', 'CREATE')` y `has_database_privilege(…, current_database(), 'CREATE')` falsos; ningún `pg_default_acl` en `eventos` ni en `pgboss`. Si el rol del worker es `crm_worker`, además: `crm_app` sigue solo con USAGE en `eventos` e INSERT en el outbox (lo de T1-227) y nada en `pgboss`.
- Los tests de T1-227 (`permisos.test.ts`) siguen pasando sin aflojarse si el rol es `crm_worker`. Si el ADR elige A, los casos 42501 de `permisos.test.ts` que esta tarea vuelve permitidos se reemplazan por los del nuevo catálogo con el motivo en Notas (cambia la premisa del test por decisión del ADR, no para que pase). Los demás tests de `plataforma/eventos` siguen pasando sin cambios.
- `SPEC.md` de eventos (o el comentario de la migración) dice qué tiene cada rol y por qué.
- `pnpm verificar` pasa.

## Fuentes

- Corrección de la revisión de la PR #249: Notas de T1-227 y comentario de `plataforma/eventos/db/migraciones/0002-app-publica-en-outbox.sql` en `origin/tarea/T1-227` (`3a4055a`). Notas de T0-41, «Pendiente fuera de `apps/worker`».
- REQ-PLA-004 (`plan/requisitos/PLA.md`: «las entregas externas se firman con HMAC y se reintentan; los handlers son idempotentes»); técnico 9.2.1 inc. 4 y 9.3.1; ADR 0003 (outbox y pg-boss), ADR 0011 (roles separados, grants explícitos), ADR 0015 (precedente de rol propio), [ADR 0018](../../docs/adr/0018-rol-de-base-del-worker-y-esquema-de-pg-boss.md) (Propuesta).
- Verificado contra `origin/tarea/T1-243` (`49cd8ce`): `plataforma/eventos/src/despachador.ts` (líneas citadas arriba), `plataforma/eventos/db/migraciones/0001-eventos.sql`, `plataforma/eventos/src/suscripciones.ts`, `plataforma/db/src/otorgamientos.ts` (`otorgar_a_app` solo por tabla), `apps/worker/src/worker.ts` (líneas 84 a 99), `infra/postgres/01-roles.sh` (`crm_app` sin CREATE en la base); pg-boss 12.38.1: `dist/attorney.js` (líneas 414 y 415, `migrate` y `createSchema` verdaderos por omisión), `dist/contractor.js` (`start`, líneas 83 a 95; `check`, líneas 255 a 264), `dist/index.js` (líneas 211 a 216 y 230 a 232), `dist/cli.js` (`plans create` y `plans migrate`).

## Notas

- Creada por T1-243 (2026-12-09). **Humana** y **prioridad alta**: toca los permisos de la base (ADR 0011) y la cadena de eventos de todos los módulos en producción, y depende de T1-227 (humana, PR #249 sin integrar; una automática no puede depender de una humana: ADR 0012, «Contexto», punto 1; T0-30, criterio 9).
- **Bloqueada** hasta que se decida el ADR 0018 (lo decide la sesión de revisión por delegación de Lorenzo). Al aceptarlo: pasa a `lista`; si se elige B, se agrega a `depende` la tarea de `plataforma/db` que da `crm_worker` en las bases de prueba.
- La composición del worker (`migrate: false`, la credencial del worker, el test de arranque en producción) es de `apps/worker`: va en T1-249, que depende de esta. La creación del rol y su credencial en `infra/`, `docker-compose.yml`, CI y el despliegue son archivos de control y los hace una persona.
- Ya cubierto, sin duplicar: T1-227 (publicar como `crm_app`) y T2-86 (suscripciones por empresa, automática, sin permisos de base). Ninguna tarea ni fila cubría los permisos del despachador ni la instalación de pg-boss: T0-41 y T1-227 los dejaron «sin tarea abierta».
