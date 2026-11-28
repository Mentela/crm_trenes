---
id: T0-42
titulo: Auditoría: dueño propio, SECURITY DEFINER y la aplicación sin UPDATE ni DELETE
etapa: 1
modulo: plataforma/auditoria
estado: hecha
depende: [T0-36, T0-40, T0-41, T0-43]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Tercera parte del [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md) y primer criterio original de T0-36: que la aplicación de verdad no pueda tocar la auditoría.

## Criterio de aceptación

- REQ-PLA-003: migración nueva que pasa la propiedad de las tablas, particiones y funciones de `auditoria` a `crm_auditoria`.
- REQ-PLA-003: función nueva `tomar_cabeza()` `SECURITY DEFINER` (bloquea y devuelve la cabeza) y `auditar()` la usa en lugar de `select … for update`, que exige UPDATE.
- REQ-PLA-003: `crear_particiones()` es `SECURITY DEFINER` de `crm_auditoria` (las particiones nuevas nacen con ese dueño), y `asegurarParticiones()` funciona como `crm_app` (test).
- Las funciones `SECURITY DEFINER` llevan `set search_path = pg_catalog, auditoria`. `encadenar()` y `proteger_cabeza()` son funciones de trigger y no necesitan EXECUTE para quien inserta. Las auxiliares que agregó T0-36 (`vuelve_al_double`, `numero_js`, `clave_utf16`, `json_canonico`, `huella_de`) también fijan `set search_path = pg_catalog, pg_temp` o califican con `pg_catalog.` cada función que llaman: hoy heredan el `search_path` de `encadenar()`, y cuando esta pase a `SECURITY DEFINER` quien las llame directo con otro `search_path` podría resolver funciones de otro esquema (test con un esquema que define un `sha256` falso).
- REQ-PLA-003: grants explícitos a `crm_app`, sin privilegios por defecto: `USAGE` en el esquema `auditoria`, INSERT y SELECT en `registro`, EXECUTE en `tomar_cabeza` y `crear_particiones`, nada en `cabeza`. Test como `crm_app`: `has_table_privilege` de UPDATE y DELETE da falso sobre `registro` y `cabeza`, y `auditar()` sigue funcionando.
- REQ-PLA-003: `proteger_cabeza` deja pasar solo `current_user = crm_auditoria`. Test que prueba **el trigger** y no la falta de privilegio: un rol temporal del test con UPDATE sobre `cabeza` intenta moverla (también con la marca de T0-36 puesta) y el error es el de `proteger_cabeza`.
- El test «el dueño de las tablas, sin superusuario, reescribe la cadena y la cabeza» conserva **la misma aserción** (la cadena verifica íntegra y solo el anclaje externo delata la reescritura) y cambia el actor: ahora actúa con `crm_auditoria`, el único dueño. La PR lo justifica.
- Antes de integrar: los roles ya existen en `infra/`, `docker-compose.yml` y CI (lo aplica una persona con el SQL de T0-40); si no, la tarea queda bloqueada.

## Fuentes

- [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md); notas de bloqueo de T0-36.

## Notas

- Creada por la sesión principal el 2026-11-26 al aceptar el ADR 0011.
- Ajustada por la sesión principal el 2026-11-26 con la revisión adversarial de la PR #45 (T0-36): `search_path` de las funciones auxiliares.

### Plan e implementación (agente T0-42, 2026-11-27)

Plan (TDD, todo en `plataforma/auditoria`): 1) tests de cada criterio, como `crm_app` (`base.poolApp`) y como dueño (`set role crm_auditoria`); 2) migración `0003-dueno-propio.sql`; 3) `auditar()` toma la cabeza con `tomar_cabeza()`; 4) `pnpm verificar`; 5) línea en `docs/arquitectura.md`.

Hecho:

- `db/migraciones/0003-dueno-propio.sql`: las cinco auxiliares (`vuelve_al_double`, `numero_js`, `clave_utf16`, `json_canonico`, `huella_de`) fijan `search_path = pg_catalog, pg_temp`; `tomar_cabeza()` nueva (`SECURITY DEFINER`, `select … for update` sobre la cabeza y la devuelve); `encadenar()` y `crear_particiones()` pasan a `SECURITY DEFINER`; las tres con `set search_path = pg_catalog, auditoria, pg_temp` (se agregó `pg_temp` al final, la práctica de PostgreSQL para `SECURITY DEFINER`: sin él, `pg_temp` se busca primero para las relaciones); `proteger_cabeza()` (sigue `SECURITY INVOKER`, tiene que ver al que actúa) deja pasar solo `current_user = crm_auditoria` y conserva la marca de T0-36 y el anidamiento; el esquema, todas las tablas, particiones y funciones pasan a `crm_auditoria`; grants explícitos con `plataforma.otorgar_a_app` (INSERT y SELECT en `registro`) y `otorgar_ejecucion_a_app` (`tomar_cabeza`, `crear_particiones`, que además quita EXECUTE a PUBLIC); EXECUTE de `encadenar()` quitado a PUBLIC; nada en `cabeza`; sin privilegios por defecto.
- `src/auditar.ts`: toma la cabeza con `auditoria.tomar_cabeza()`.
- `src/auditoria.test.ts`: los tests migran como `crm_migrador` (`base.migrar`); bloque nuevo «roles separados» (dueños, `SECURITY DEFINER` y `search_path`, privilegios de `crm_app` con `has_table_privilege`/`has_function_privilege`, `auditar()` y paralelo como `crm_app`, `asegurarParticiones()` como `crm_app` con particiones de `crm_auditoria`, `proteger_cabeza` contra un rol temporal con UPDATE y la marca puesta desde un trigger anidado, y auxiliares contra un esquema `falso` con `sha256`, `encode`, `jsonb_typeof` y `length` falsos delante de `pg_catalog`).
- Test «el dueño de las tablas, sin superusuario, reescribe la cadena y la cabeza»: **misma aserción** (la cadena verifica íntegra y solo el anclaje externo delata la reescritura); cambia el actor: antes un rol temporal que migraba y quedaba dueño (el modelo de un solo rol); ahora `crm_auditoria`, el único dueño, al que se llega con `set role` desde `crm_migrador` (es `NOLOGIN`). El helper afirma que actúa como `crm_auditoria` sin superusuario. Es la consecuencia que el ADR 0011 anticipa: el dueño (y quien tenga su membresía) sigue pudiendo apagar triggers; lo delata el anclaje.
- `REQ-PLA-003` ya estaba `Estado: hecho`; no se tocó.

Verificación: `pnpm exec vitest run plataforma/auditoria` 43/43 en verde, tres corridas seguidas. `pnpm verificar` con `DATABASE_URL=postgres://crm:crm@localhost:5432/crm_t0_42`: lint, tipos, límites y trazabilidad en verde; en la suite completa fallaron solo tests de tiempos de `plataforma/db` (`crear y borrar una base desde la plantilla tarda menos de 1 s`, `si una conexión no se cierra nunca…`, `db:migrar …` por timeout) mientras el PostgreSQL compartido estaba saturado por otros agentes (llegó a reiniciarse por «too many clients»; 460 bases, CPU ~190 %). Esos archivos pasan corridos solos. Ver la PR para la última corrida.

Para la persona (antes de integrar; criterio «los roles ya existen en infra/, docker-compose.yml y CI»):

- Actualizado en la revisión de la PR (merge de `desarrollo` con la #60): `infra/postgres/01-roles.sh` ya crea `crm_app`, `crm_auditoria` y `crm_migrador` (con `grant create on database … to crm_auditoria`) y `docker-compose.yml` lo monta, así que un PostgreSQL de desarrollo **nuevo** ya tiene los roles. CI no los crea en `ci.yml`, pero los tests pasan porque `@crm/db/pruebas` los crea con el superusuario del servicio. **La migración sigue fallando en un servidor sin `crm_app` y `crm_auditoria`** (`alter … owner to crm_auditoria`, `grant … to crm_app`): un volumen de desarrollo creado antes de la #60 (el init no se vuelve a correr), una base gestionada, o la base `crm` ya migrada por el superusuario `crm` (pendiente de T0-40). Ahí hay que aplicar antes el SQL de las Notas de T0-40.
- `verificarCadena()` y `anclarCabeza()` leen `auditoria.cabeza`, y `crm_app` no tiene nada en ella (criterio de esta tarea): tienen que correr con otro rol (un auditor con SELECT en `cabeza` y `registro`). Si el worker los va a programar con la credencial de la aplicación, hace falta una tarea nueva (por ejemplo una `leer_cabeza()` `SECURITY DEFINER` de solo lectura, sin `for update`).
- Migraciones futuras de `auditoria`: lo que cree `crm_migrador` queda suyo; tienen que pasarlo a `crm_auditoria` (`alter … owner`) o crearlo con `set local role crm_auditoria`.
- `crear_particiones(desde, meses)` es ejecutable por `crm_app`. En la revisión de la PR se le puso tope a `meses` (1 a 24) con test, porque un valor enorme agotaba la tabla de bloqueos del servidor, y se rechaza un `desde` nulo, infinito o antes de Cristo (con una fecha BC, `to_char(…, 'YYYY_MM')` daba el nombre del mes real, que quedaba ocupado por una partición de otro rango y el worker no lo creaba). Fuera de eso, `desde` no está acotado: llamadas repetidas con fechas lejanas pueden acumular particiones vacías que `crm_app` no puede borrar y que encarecen la planificación de las consultas a `registro`. Acotarlo respecto de la hora de la base rompería los tests que crean particiones en 2031-2034 y 2020, así que queda para otra tarea (por ejemplo, un `asegurar_particiones_siguientes()` sin parámetros para `crm_app`).
- También en la revisión: se quitó EXECUTE a PUBLIC en **todas** las funciones de `auditoria` (antes seguían ejecutables las cinco auxiliares, `rechazar_cambios` y `proteger_cabeza`), con un test que recorre `aclexplode` de cada función. Las funciones que creen migraciones futuras vuelven a nacer con EXECUTE para PUBLIC: cada una tiene que quitárselo, como hace esta.
