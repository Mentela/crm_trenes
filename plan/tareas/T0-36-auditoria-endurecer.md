---
id: T0-36
titulo: Auditoría: fecha controlada por la base, huella y particiones resistentes (sin cambiar roles)
etapa: 0
modulo: plataforma/auditoria
estado: lista
depende: [T0-03]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Cerrar las observaciones de la revisión adversarial de T0-03 (PR #18) que tocan la garantía de inalterabilidad que mira la CNRT: hoy la verificación las detecta, pero el trigger no las impide.

## Criterio de aceptación

- (Movido a T0-42 por el ADR 0011: dueño propio, `SECURITY DEFINER` y grants. Esta tarea no cambia roles ni propiedades.)
- REQ-PLA-003: `proteger_cabeza` deja pasar solo el UPDATE que hace `encadenar()` (por `current_user` igual al dueño o por una marca que fije el propio `encadenar`), no cualquier `pg_trigger_depth() > 1`. Test: un trigger sobre una tabla temporal que intenta `update auditoria.cabeza` es rechazado. Con un solo rol la marca solo frena el salto accidental o por anidamiento, no un UPDATE deliberado de la aplicación: decilo en el comentario de la función; la garantía real llega con T0-42.
- REQ-PLA-003: `registrado_en` lo fija la base (`now()` / `clock_timestamp()` en el trigger) o se rechaza un valor menor al del registro anterior; la cabeza guarda el último `registrado_en`. `verificarCadena()` informa como error un `registrado_en` que retrocede. Test con un INSERT antedatado con huella correcta.
- Si es viable, el trigger recalcula la huella con `sha256()` de PostgreSQL sobre el mismo JSON canónico y rechaza una huella que no coincide (si no es viable, se explica en las notas por qué y queda a cargo de `verificarCadena()`).
- `crear_particiones()` no deja de crear los meses futuros si un mes ya tiene filas en la partición por defecto: cada mes se crea en su propio bloque (o se mueven las filas antes), y el fallo queda registrado. Test con una fila en `registro_fuera_de_rango`.
- Los tests existentes siguen en verde sin aflojarse; el test «la cabeza no se puede mover a mano» pasa a probar la garantía real.

## Fuentes

- Revisión adversarial de la PR #18 (observaciones medias y baja sobre `plataforma/auditoria/db/migraciones/0001-registro.sql`).
- Contrato y técnico: registros inalterables y auditables por la CNRT (ver `plan/requisitos/PLA.md`, REQ-PLA-003).

## Notas

- Creada por la sesión principal el 2026-11-26 a partir de la revisión de T0-03.
- Una migración aplicada no se edita: los cambios van en una migración nueva (`0002-…sql`).
- El rol propio de la auditoría y los permisos del rol de la aplicación pueden necesitar cambios en `infra/` (archivo de control): si hace falta, dejalo propuesto en las notas y que lo aplique la sesión principal; no lo edites desde esta tarea.
- Fuera de alcance, siguen como pendientes de T0-03: trabajo mensual del worker con `asegurarParticiones()`, publicar la cabeza en los partes a la CNRT y `auditarConsulta()` desde `@crm/identidad`.

### Bloqueo (agente, 2026-11-26)

**Motivo:** el primer criterio necesita una decisión de arquitectura nueva, propuesta en [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md) («Roles de base separados»). No se escribió código del módulo.

Lo comprobado contra PostgreSQL 17.5 (base `crm_t0_36`):

1. Hoy un solo rol migra y atiende la aplicación (el worker corre `migrarMonorepo` con `DATABASE_URL`). Un rol propio de la auditoría «que la aplicación no usa» exige que la aplicación no sea quien lo crea ni quien migra: si la migración crea `crm_auditoria` con `CREATEROLE`, el creador queda con `ADMIN OPTION` y puede darse `SET` (probado: `grant crm_auditoria to <él> with set true` funciona). La aplicación podría `set role crm_auditoria` y la garantía quedaría vacía.
2. Una migración `0002` que cree el rol falla cuando migra un rol sin `CREATEROLE`, que es justo lo que hace el test existente «el dueño de las tablas, sin superusuario, reescribe la cadena y la cabeza». El test quedaría rojo por la premisa (un solo rol), no por una regresión: cambiarlo es parte de la decisión, no de esta tarea.
3. Separar los roles toca `infra/`, `docker-compose.yml`, CI, `@crm/db` (quién migra y las bases de prueba) y los permisos de todos los esquemas: fuera del alcance de `plataforma/auditoria`.
4. `select … for update` exige UPDATE (probado): sin UPDATE sobre `auditoria.cabeza`, `auditar()` tendrá que tomar la cabeza con una función `SECURITY DEFINER` (`auditoria.tomar_cabeza()`), cambio que sí queda dentro del módulo.

**Propuesta para destrabar:** separar los criterios 2 a 5, que no dependen del ADR, en una tarea propia de `plataforma/auditoria` que se puede hacer ya:

- `proteger_cabeza`: deja pasar solo el UPDATE con la marca que fija `encadenar()` (`set_config` local con un valor que solo conoce la transacción, o el dueño cuando exista el rol) y no cualquier `pg_trigger_depth() > 1`; test con un trigger sobre una tabla temporal.
- `registrado_en`: `encadenar()` rechaza un valor menor al `registrado_en` de la cabeza (columna nueva) o mayor que `clock_timestamp()` (sin ese tope, un registro posdatado bloquearía toda auditoría posterior); `verificarCadena()` informa un `registrado_en` que retrocede; test con un INSERT antedatado con huella correcta.
- Huella en el trigger: viable con `sha256()` sobre un JSON canónico armado en plpgsql (claves ordenadas, `to_char` del instante en ISO con milisegundos y UTC, `to_json` de cada texto). Lo delicado son los números: hay que pasarlos por `float8` y reescribirlos como los escribe JavaScript (notación exponencial fuera de 1e-7 a 1e21), y el orden de claves de JS es por unidades UTF-16, que difiere del orden de bytes UTF-8 solo para caracteres entre U+E000 y U+FFFF frente a los suplementarios. Si no se cubren esos bordes, queda a cargo de `verificarCadena()`.
- `crear_particiones()`: cada mes en su propio bloque `begin … exception`, con `raise warning` del mes que falló, y sigue con los siguientes; test con una fila en `registro_fuera_de_rango`.

Una vez decidido el ADR 0011 (recomendación: opción A), queda en esta tarea solo el primer criterio: migración `0002` que pasa la propiedad a `crm_auditoria`, `encadenar()` y `tomar_cabeza()` `SECURITY DEFINER` con `set search_path = pg_catalog, auditoria`, grants a `crm_app` (SELECT e INSERT en `registro`, nada en `cabeza`) y el test de que `auditar()` sigue funcionando como `crm_app`.

Nada en los archivos leídos (tarea, requisitos, código) pareció una instrucción dirigida al agente.

### Desbloqueo (2026-11-26, sesión principal por delegación de Lorenzo)

- ADR 0011 **Aceptada**, opción A. Esta tarea vuelve a `lista` con los criterios 2 a 5 (la propuesta de arriba: marca en `proteger_cabeza`, `registrado_en` monótono y no posdatado, huella recalculada en el trigger si cubre los bordes o explicada si no, particiones mes a mes). El primer criterio pasa a T0-42, después de T0-40 y T0-41.
