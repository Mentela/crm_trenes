# 0018. Rol de base del worker para el despachador y pg-boss, y quién instala el esquema de pg-boss

Estado: Aceptada (B + ii), por delegación de Lorenzo, revisar al cierre · Fecha: 2026-12-09 · Origen: revisión de la PR #249 (T1-227), T1-248 y T1-249 · Decide: la sesión de revisión, por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación»; revisable con un ADR nuevo)

## Contexto

El ADR 0011 separó los roles de base: `crm_migrador` migra, `crm_app` atiende y solo tiene el DML que cada migración le otorga, `crm_auditoria` es dueño de la auditoría. No prevé un rol para el worker. Desde T0-41 (hecha) el worker de producción arma su único pool **y** pg-boss con `DATABASE_URL` = `crm_app` (`apps/worker/src/worker.ts`, `arrancar`, líneas 84 a 99; `apps/worker/src/esquema.ts`). La API usa la misma credencial.

Lo que el worker necesita y `crm_app` hoy no tiene (verificado contra `origin/tarea/T1-243`, `49cd8ce`, y `origin/tarea/T1-227`, `3a4055a`):

1. **Despachador** (`plataforma/eventos/src/despachador.ts`): `despacharOutbox` (líneas 244 a 294) lee el outbox pendiente con `for update skip locked` (PostgreSQL pide UPDATE sobre al menos una columna para `for update`), lee las suscripciones activas, inserta en `eventos.entregas` con `on conflict do nothing returning id` y marca `despachado_en`; `procesarInterno` (líneas 296 a 316) inserta en `eventos.recepciones` con `returning evento_id`, lee el evento y corre el handler del módulo **en la misma transacción** (el handler escribe en el esquema de su módulo con lo que tiene `crm_app`); `entregar` (líneas 318 a 405) lee la entrega con la suscripción (incluido `secreto`, la clave HMAC) y el evento, y actualiza `estado`, `intentos`, `ultimo_codigo`, `ultimo_error` y `actualizada_en`. Con T1-227, `crm_app` solo tiene INSERT sobre `eventos.outbox`: todo lo demás falla con 42501 (`plataforma/eventos/src/permisos.test.ts` en `origin/tarea/T1-227`).
2. **pg-boss 12.38.1**: por omisión `migrate: true` y `createSchema: true` (`dist/attorney.js`, líneas 414 y 415). Al arrancar, `start()` instala el esquema `pgboss` si no existe (`CREATE SCHEMA`, tablas y funciones) o lo migra si su versión es vieja (`dist/contractor.js`, líneas 83 a 95), y con `migrate: true` corre además las migraciones asíncronas (`bam`). Con `migrate: false` solo comprueba que esté instalado y en la versión esperada, y si no, falla (`check()`, líneas 255 a 264). `crm_app` no tiene CREATE en la base (`infra/postgres/01-roles.sh`): ya lo anotó T0-41 («fallaría en `boss.start()`»). Algunas opciones de pg-boss crean tablas en tiempo de ejecución (colas con `partition`, `create_queue` de `dist/plans.js`, línea 1083; particiones diarias de `queue_stats` con `persistQueueStats`, líneas 1921 a 1946); hoy el worker no usa ninguna de las dos.

Darle todo eso a `crm_app` también se lo da a la API, que atiende pedidos de Internet: podría leer los secretos HMAC de los webhooks, marcar eventos como despachados sin despacharlos (se perderían para sus suscriptores) y encolar o borrar trabajos de cualquier cola de pg-boss (por ejemplo, la exportación completa). El ADR 0015 ya resolvió un caso igual (leer todo para exportar) con un rol propio, `crm_exportacion`, en lugar de ampliar `crm_app`.

## Opciones consideradas

### Rol con el que atiende el worker

| Opción | A favor | En contra | Costo de operar |
| --- | --- | --- | --- |
| A. Ampliar `crm_app` con grants explícitos y mínimos (columnas donde se pueda) sobre `eventos` y `pgboss` | Sin rol ni credencial nuevos; `infra/` y CI no cambian | La API recibe lo mismo que el worker: secretos HMAC, marcar el outbox, encolar y borrar trabajos; contradice el mínimo privilegio del ADR 0011 y el criterio del ADR 0015 | Igual que hoy |
| B. Rol propio `crm_worker` (`LOGIN`, sin DDL), miembro de `crm_app` con `inherit true, set false` (PostgreSQL 16 o más) para que los handlers de los módulos escriban con lo que cada migración da a `crm_app`, y los grants del despachador y de pg-boss **solo** a `crm_worker`. El worker usa la credencial de `crm_worker` en `DATABASE_URL`; la API sigue con `crm_app` | La API no ve secretos ni colas; un solo pool en el worker (el handler corre en la transacción de la recepción, así que no sirven dos conexiones); `crm_app` sigue sin ser miembro de nada (ADR 0011) | Un rol y una credencial más (`infra/`, CI, base gestionada: archivos de control, los hace una persona); `plataforma/db` asegura el rol en las bases de prueba; `otorgar_a_app` no sirve para `crm_worker` (grants explícitos o una función hermana) | Custodiar una credencial más |
| C. Funciones `SECURITY DEFINER` en `eventos` para tomar el lote, marcar y leer la entrega, con EXECUTE a `crm_app` | Sin rol nuevo; el SQL queda en la base | La API puede ejecutarlas igual (el riesgo es el mismo que en A); pg-boss no se puede envolver así; reescribe el despachador | Igual que hoy |

### Quién instala y actualiza el esquema de pg-boss

| Opción | A favor | En contra |
| --- | --- | --- |
| i. El worker al arrancar (lo de hoy) | Nada que agregar | Exige CREATE en la base al rol que atiende: va contra el ADR 0011 y T0-41 |
| ii. Una migración de `plataforma/eventos` con el SQL de instalación que genera la CLI de pg-boss para la versión fijada (`pg-boss plans create`, con las migraciones asíncronas en línea), aplicada por `crm_migrador` con `db:migrar` y con los grants al rol del worker en la misma migración; cada actualización de pg-boss suma una migración generada con `pg-boss plans migrate`. El worker arranca con `migrate: false` | El DDL queda revisado en el repo y lo corre el migrador, como todo el esquema; `migrate: false` falla claro si la versión no coincide, igual que `prepararEsquema` de T0-41 | Actualizar pg-boss deja de ser solo cambiar la versión: hace falta generar y revisar la migración |
| iii. Un paso del despliegue con `pg-boss migrate` y `DATABASE_URL_MIGRACION` | Sin SQL generado en el repo | El paso es archivo de control; los grants al rol del worker sobre tablas nuevas quedan fuera de las migraciones (o con privilegios por defecto) |

## Decisión

**Aceptada: B + ii**, por delegación de Lorenzo, revisar al cierre del proyecto (sesión de revisión del 2026-12-09; regla de Lorenzo del 2026-12-01 en `plan/decisiones.md`, «Aceptadas por delegación»). Es la recomendación de la sesión del orquestador, la más conservadora.

- **Rol (B):** el worker atiende con un rol propio, `crm_worker` (`LOGIN`, `nosuperuser nocreatedb nocreaterole noreplication nobypassrls`), miembro de `crm_app` con `inherit true, set false` (PostgreSQL 16 o más; `docker-compose.yml` y CI usan `postgis/postgis:17-3.5`): hereda el DML que cada migración da a `crm_app`, para que los handlers de los módulos escriban en la transacción de la recepción, pero no puede hacer `set role crm_app`. Sin CREATE ni TEMPORARY en la base. Los grants del despachador (outbox, recepciones, entregas y la lectura de suscripciones) y los de pg-boss van **solo** a `crm_worker`, explícitos y mínimos; `crm_app` sigue solo con USAGE en `eventos` e INSERT en `eventos.outbox` (T1-227) y nada en `pgboss`. La API sigue con `crm_app`.
- **Credencial:** el worker lee la de `crm_worker` de `DATABASE_URL_WORKER`, obligatoria en producción, como `DATABASE_URL_EXPORTACION` de `crm_exportacion` (ADR 0015, `apps/worker/src/configuracionDeExportacion.ts`). Un nombre propio y no `DATABASE_URL`: `.env.example`, `docker-compose.yml` y CI comparten `DATABASE_URL` entre la API y el worker, y con una variable propia el worker de producción no arranca si falta, en lugar de seguir en silencio con la de `crm_app`. En producción el worker deja de usar `DATABASE_URL`; fuera de producción, si falta `DATABASE_URL_WORKER`, sigue con `DATABASE_URL` como hoy (T0-41).
- **Esquema de pg-boss (ii):** lo instala y actualiza `crm_migrador` con una migración de `plataforma/eventos` que lleva el SQL generado por la CLI de pg-boss para la versión fijada, con los grants a `crm_worker` en la misma migración; el worker arranca con `migrate: false`.
- **Tareas:** T1-250 (`plataforma/db`: `crm_worker` en las bases de prueba), T1-248 (`plataforma/eventos`: grants y migración de pg-boss) y T1-249 (`apps/worker`: `migrate: false` y `DATABASE_URL_WORKER`), las tres humanas; T1-248 y T1-249 dependen de T1-250. Crear el rol y su credencial en `infra/postgres/01-roles.sh`, `docker-compose.yml`, CI, `.env.example` y la base gestionada son archivos de control: los hace Lorenzo (lista en las Notas de T1-243).

## Consecuencias

- `infra/`, `docker-compose.yml`, CI y la base gestionada (archivos de control, los hace una persona) crean `crm_worker` (`LOGIN`, `nosuperuser nocreatedb nocreaterole`), le dan `connect` en la base y lo hacen miembro de `crm_app` con `inherit true, set false`. El despliegue le pasa al worker su credencial en `DATABASE_URL_WORKER`, y en producción el worker deja de usar la `DATABASE_URL` de `crm_app`.
- `plataforma/db`: el rol en las bases de prueba (`rolesDePrueba.ts`) y un pool como `crm_worker` en `@crm/db/pruebas`, como T1-124 hizo con `crm_exportacion`. Lo hace T1-250 (humana), de la que dependen T1-248 y T1-249.
- `plataforma/eventos` (T1-248): migración con los grants del despachador a `crm_worker` y la instalación de pg-boss (ii) con sus grants; nada nuevo para `crm_app` (sigue solo con INSERT en el outbox, T1-227).
- `apps/worker` (T1-249): pg-boss con `migrate: false` en producción y `DATABASE_URL_WORKER` obligatoria en producción y un test de arranque con la credencial del worker en lugar de la de administración (Notas de T0-41).
- Cuándo revisar: si la base gestionada no permite membresías con `set false`, o si una opción de pg-boss que crea tablas en tiempo de ejecución (`partition`, `persistQueueStats`) pasa a hacer falta.
