---
id: T1-302
titulo: Auditoría: el ancla en dos pasos no ancla una cola nueva alterada entre la foto y tomar_cabeza(), fija READ COMMITTED y su documentación describe el diseño integrado
etapa: 1
modulo: plataforma/auditoria
estado: hecha
depende: [T1-277]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Seguimientos de la revisión de la PR #312 (T1-277, sobre `2be8b44`; integrada en `desarrollo` como `d7803b3`). `anclarCabeza()` (`plataforma/auditoria/src/verificar.ts`) quedó en dos pasos: `verificarHastaLaFoto` recorre la cadena en una foto REPEATABLE READ de solo lectura y `agregarRegistroDeAncla`, en una transacción corta, toma la cabeza con `auditoria.tomar_cabeza()`, verifica con `avanzar` la cola confirmada después de la foto y con `contraElFinal` que la cadena termine en la cabeza, y agrega el registro de ancla. Es el punto 1 del ADR 0020 enmendado el 2026-12-15 ([T1-301](T1-301-plan-seguimientos-de-las-pr-309-a-312-y-enmienda-del-adr-0020.md)).

La revisión dejó un medio y dos bajos:

1. **Medio.** Ningún test prueba lo que hace distinto el paso 2: que un registro de la cola nueva (confirmado después de la foto) **alterado antes de `tomar_cabeza()`** impide anclar. El test que lo promete por el título, «REQ-PLA-003: con crm_app, si la cola agregada después de la foto está rota o la cabeza no la sigue, no ancla» (`ancla.test.ts`, `describe` «anclarCabeza: con tráfico real y con el rol de la aplicación»), borra el registro 2 **antes** de llamar a `anclarCabeza()`: la foto ya ve la cadena recortada y lo que falla es la comparación del final contra la cabeza (`contraElFinal`), no la verificación de una cola nueva. El título promete algo que el test no prueba.
2. **Bajo.** `agregarRegistroDeAncla` abre `db.transaction()` sin nivel de aislamiento: queda en el `default_transaction_isolation` de la base o del rol. Si alguien lo sube a REPEATABLE READ o SERIALIZABLE, vuelve el problema que la enmienda resolvió (no ancla con escritores concurrentes).
3. **Bajo.** `docs/arquitectura.md` (el patrón «Escritura que se confirma antes de publicar fuera de la base, con reintento por serialización», T1-277) y el título del test «REQ-PLA-003: un error de serialización reintenta todo el ancla y publica una sola vez; si no cede, lanza sin publicar» (`describe` «anclarCabeza: transacción, publicación y reintentos») describen el diseño viejo: una transacción REPEATABLE READ propia que reintenta todo (verificar y escribir). La nota «Hecho» de T1-277 ya la anotó T1-301 con una enmienda.

## Criterio de aceptación

- **Test nuevo** con `REQ-PLA-003` en el título, contra PostgreSQL real y con la conexión de `crm_app` (`base.dbApp`): después de que `verificarHastaLaFoto` sacó su foto y antes de que `agregarRegistroDeAncla` llame a `tomar_cabeza()`, otra conexión confirma escrituras auditadas y **altera** uno de esos registros nuevos (por ejemplo cambia su `despues` o su `huella` con `session_replication_role = replica`, como el test existente). `anclarCabeza()` lanza con el motivo del registro alterado, **no publica** (`publicar` nunca se llama) y **no deja** registro de ancla en la cadena. Otro caso igual con la cola nueva íntegra ancla y publica la cabeza. Para intercalar la alteración entre los dos pasos de forma determinista **sin tocar código de producción**, la opción preferida es usar el candado que el paso 2 ya pide: otra conexión abre una transacción y toma la cabeza con `tomar_cabeza()` (el `select … for update` de la migración `0003-dueno-propio.sql`) antes de llamar a `anclarCabeza()`; el paso 1 no lee la cabeza y termina su foto, y el paso 2 queda esperando en `tomar_cabeza()`, cosa que el test confirma en `pg_locks`/`pg_stat_activity` (la sesión de `anclarCabeza` con `wait_event_type = 'Lock'`) en vez de dormir. Con la cabeza tomada, esa misma transacción hace las escrituras auditadas, altera una y confirma, lo que libera el paso 2. Un `pg_advisory_lock` de prueba no sirve sin agregar su toma a `verificar.ts`. Solo si ese camino no resulta determinista, la tarea usa un gancho interno de prueba que no se exporte desde `src/index.ts`, y lo explica en el test y en la PR; no se agrega nada al contrato público del paquete. El test falla si `agregarRegistroDeAncla` deja de verificar la cola nueva (se prueba quitando el `avanzar` del paso 2 y se anota en la PR).
- **Título del test existente corregido**, sin tocar sus asserts: «REQ-PLA-003: con crm_app, si la cola agregada después de la foto está rota o la cabeza no la sigue, no ancla» pasa a describir lo que prueba (por ejemplo «REQ-PLA-003: con crm_app, si la cadena se recortó sin mover la cabeza, no ancla»). Lo que el título viejo prometía lo cubre el test nuevo.
- **READ COMMITTED explícito:** `agregarRegistroDeAncla` abre su transacción con `.setIsolationLevel("read committed")`, con un comentario que cite el ADR 0020, punto 1 (enmienda del 2026-12-15): con la cabeza tomada por `tomar_cabeza()` las escrituras concurrentes no la mueven, y un nivel más alto volvería a fallar por serialización. Test: con `default_transaction_isolation = 'repeatable read'` en la sesión (o en el rol de la base de prueba) y escrituras auditadas concurrentes, `anclarCabeza()` ancla igual. La PR muestra si ese test falla sin el arreglo; si la falla no se puede reproducir de forma determinista, lo dice y el test queda como regresión.
- **Documentación del diseño integrado:**
  - `docs/arquitectura.md`, patrón de T1-277 («Escritura que se confirma antes de publicar fuera de la base, con reintento por serialización»): se reescribe para el diseño en dos pasos (foto REPEATABLE READ de solo lectura sin bloquear; transacción corta READ COMMITTED que toma la cabeza, verifica la cola nueva y escribe; publicar después del `commit`; `40001` y `40P01` reintentan solo la transacción corta). La línea se reemplaza en el lugar (borrar líneas de `docs/arquitectura.md` pide una persona: esta tarea ya es humana).
  - El título del test «REQ-PLA-003: un error de serialización reintenta todo el ancla y publica una sola vez; si no cede, lanza sin publicar» pasa a decir que reintenta la transacción corta (por ejemplo «REQ-PLA-003: un error de serialización reintenta la transacción del registro de ancla y publica una sola vez; si no cede, lanza sin publicar»), sin tocar sus asserts.
  - El JSDoc de `anclarCabeza`, `verificarHastaLaFoto` y `agregarRegistroDeAncla` y `plataforma/auditoria/SPEC.md` («Qué se ancla») dicen lo mismo que el ADR 0020 enmendado; si ya lo dicen, no se tocan.
- Ningún test existente se afloja: solo cambian los dos títulos de arriba. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #312 (T1-277), sesión del 2026-12-15 sobre `2be8b44`: un medio (test de la cola nueva y título engañoso) y dos bajos (aislamiento explícito; documentación y títulos del diseño viejo).
- [ADR 0020](../../docs/adr/0020-anclas-con-registro-con-sal-sin-revelar-la-cola-de-depurados.md), punto 1 y «Enmienda del 2026-12-15»; técnico 9.1.4 y 9.2.5; REQ-PLA-003.
- `origin/desarrollo` (`d7803b3`): `plataforma/auditoria/src/verificar.ts` (`anclarCabeza`, `verificarHastaLaFoto`, `agregarRegistroDeAncla`, `avanzar`, `contraElFinal`) y `src/ancla.test.ts` (los tests citados por su título); `docs/arquitectura.md` (patrón de T1-277).

## Notas

- Creada el 2026-12-15 por [T1-301](T1-301-plan-seguimientos-de-las-pr-309-a-312-y-enmienda-del-adr-0020.md).
- **Humana:** es `plataforma/auditoria` (zona marcada), cambia títulos de tests existentes y borra una línea de `docs/arquitectura.md`. Depende de T1-277, humana y ya `hecha`.
- Toca `verificar.ts` como [T1-288](T1-288-auditoria-leeranclajes-compartido-y-proveedor-perezoso-de-anclajes-en-verificarparaterceros.md) (el `hueco` del registro de ancla): no dependen entre sí, pero conviene tomarlas en serie.
- El nit de `comprobarRegistro` (devuelve `despues.sal` de un registro de ancla) quedó en la sección e de `plan/handoff-cierre.md`, no en esta tarea.
- **Plan (2026-12-15, agente de T1-302):** (1) tests nuevos en `ancla.test.ts` que intercalan escrituras entre los dos pasos con el candado de `tomar_cabeza()` y lo confirman en `pg_stat_activity`; (2) `.setIsolationLevel("read committed")` en `agregarRegistroDeAncla` con la cita del ADR 0020; (3) los dos títulos; (4) la línea del patrón de T1-277 en `docs/arquitectura.md`, el JSDoc de `anclarCabeza` y `SPEC.md`.
- **Hecho (2026-12-15):**
  - Describe nuevo «anclarCabeza: la cola confirmada entre la foto y tomar_cabeza()» en `plataforma/auditoria/src/ancla.test.ts`, con la ayuda `entreLaFotoYTomarLaCabeza`: otra transacción (rol administrador) toma la cabeza con `tomar_cabeza()` antes de llamar a `anclarCabeza(base.dbApp, …)`; espera, consultando `pg_stat_activity` con `pg_blocking_pids` (sin dormir un tiempo fijo), a que la sesión de `crm_app` quede frenada (`wait_event_type = 'Lock'`, consulta `tomar_cabeza`); recién ahí audita dos registros, altera uno con `session_replication_role = replica` y confirma. Sin ganchos en producción. Tres tests: (a) con el registro 3 alterado lanza con «registro 3, el contenido del registro no coincide con su huella», no publica y no deja registro de ancla; (b) con la cola íntegra ancla en el 5 (`auditoria.ancla/4`) y publica la cabeza; (c) con `alter role crm_app in database <base de prueba> set default_transaction_isolation = 'repeatable read'` y una escritura que mueve la cabeza cada vez que el paso 2 espera (hasta 3 rondas), ancla igual.
  - Mutaciones: sin el `avanzar` del paso 2, (a) falla (el motivo pasa a ser el del final contra la cabeza) y también fallan (b) y los dos de tráfico concurrente; sin `.setIsolationLevel("read committed")`, (c) falla con `could not serialize access due to concurrent update` (3 de 3 corridas).
  - (c) aprendió algo de PostgreSQL: el que espera un `for update` vuelve a tomar la versión nueva de la fila al liberarse y la ronda siguiente puede ganarle; por eso el test acepta una o más esperas y comprueba que el ancla cubra todos los registros agregados.
  - `verificar.ts`: `agregarRegistroDeAncla` abre su transacción con `.setIsolationLevel("read committed")` y el comentario del ADR 0020, punto 1 (enmienda del 2026-12-15); el JSDoc de `anclarCabeza` dice READ COMMITTED.
  - Títulos corregidos sin tocar asserts: «…si la cadena se recortó sin mover la cabeza, no ancla» y «…reintenta la transacción del registro de ancla y publica una sola vez…».
  - `docs/arquitectura.md`: la línea del patrón de T1-277 se reemplazó en el lugar por el diseño en dos pasos (y la técnica de intercalar con el candado). `SPEC.md` («Qué se ancla», 1.2): READ COMMITTED explícito y por qué.
  - `REQ-PLA-003` ya estaba `hecho`: no cambia.

