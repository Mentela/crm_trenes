---
id: T0-36
titulo: Auditoría: fecha controlada por la base, huella y particiones resistentes (sin cambiar roles)
etapa: 0
modulo: plataforma/auditoria
estado: hecha
depende: [T0-03]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Cerrar las observaciones de la revisión adversarial de T0-03 (PR #18) que se pueden resolver sin cambiar roles: hoy la verificación las detecta, pero el trigger no las impide. La garantía completa (que la aplicación no sea dueña de la auditoría) llega con T0-40, T0-41, T0-43 y T0-42 (ADR 0011).

## Criterio de aceptación

- (Movido a T0-42 por el ADR 0011: dueño propio, `SECURITY DEFINER` y grants. Esta tarea no cambia roles ni propiedades.)
- REQ-PLA-003: `proteger_cabeza` deja pasar solo el UPDATE que hace `encadenar()` (por una marca que fije el propio `encadenar`), no cualquier `pg_trigger_depth() > 1`. Test: un trigger sobre una tabla temporal que intenta `update auditoria.cabeza` es rechazado. Con un solo rol la marca solo frena el salto accidental o por anidamiento, no un UPDATE deliberado de la aplicación: decilo en el comentario de la función; la garantía real llega con T0-42.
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
- Esta tarea no cambia roles, propiedades ni permisos: eso es de T0-40, T0-41, T0-43 y T0-42 (ADR 0011).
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

### Hecho (agente, 2026-11-26)

Plan (variante autónoma de `delta4c-dev:feature`): tests de cada criterio primero (rojos), migración nueva `0002-endurecer.sql` (la `0001` aplicada no se edita), ajustes mínimos en `auditar.ts` y `verificar.ts`, verificación completa.

- **Marca de `encadenar()`** (`proteger_cabeza`): la cabeza solo acepta el UPDATE anidado que trae en `auditoria.marca_de_encadenar` el valor `<xact id>/<secuencia nueva>/<huella nueva>`, que fija `encadenar()` con `set_config(..., true)` justo antes y borra justo después. Un trigger sobre una tabla temporal que hace `update auditoria.cabeza` (lo que antes pasaba con `pg_trigger_depth() > 1`) se rechaza. El comentario de la función dice el límite: con un solo rol la marca frena el salto accidental o por anidamiento, no un UPDATE deliberado; la garantía real llega con T0-42.
- **`registrado_en`**: columna nueva `auditoria.cabeza.registrado_en` (las cadenas existentes toman el de su último registro; génesis `-infinity`). `encadenar()` rechaza un valor menor al de la cabeza («retrocede») o mayor que `clock_timestamp()` («posterior a la hora de la base»), y la cabeza guarda el último. `verificarCadena()` informa un `registrado_en` que retrocede respecto del registro anterior.
- **Huella en el trigger: viable y hecha.** `auditoria.huella_de()` recalcula con `sha256()` el mismo JSON canónico que `huellaDeRegistro()` y `encadenar()` rechaza una huella que no coincide. Bordes cubiertos: claves ordenadas por unidades UTF-16 como `Array.prototype.sort()` (`auditoria.clave_utf16()`: sube los bytes iniciales EE/EF por encima de los suplementarios); textos con `to_json` (escapa igual que `JSON.stringify`); fechas `YYYY-MM-DDTHH:MI:SS.MSZ` en UTC (años 0001–9999; fuera de eso o infinito se rechaza); números con `auditoria.numero_js()`, que reproduce `Number::toString` de JS. No alcanza con `float8::text`: su Ryu a veces da un dígito de más (`9.859999999999999e+21` donde JS escribe `9.86e+21`); por eso parte del valor exacto del double (mantisa × 2^e como entero decimal, `power()` de numeric es exacto en ese rango, comprobado de 5^0 a 5^1075 y de 2^0 a 2^971) y busca el decimal más corto que vuelve al mismo double, el más cercano y con empate a par. Un test compara ~5000 doubles al azar (bits aleatorios, subnormales incluidos) contra `JSON.stringify`; una corrida aparte con 200 000 dio 0 diferencias.
- **Particiones**: `crear_particiones()` crea cada mes en su propio bloque `begin … exception`; el mes que falla (filas en `registro_fuera_de_rango`) deja un `WARNING` y se devuelve en un `text[]`, y se sigue con los siguientes. `asegurarParticiones()` devuelve esos nombres (antes `void`).
- **Tests** (`plataforma/auditoria/src/auditoria.test.ts`): el de «la cabeza no se puede mover a mano» suma el caso desde un trigger anidado; nuevos: trigger sobre tabla temporal, INSERT antedatado con huella correcta, INSERT posdatado, `verificarCadena` con `registrado_en` que retrocede, huella recalculada (rechaza contenido cambiado y huella falsa, acepta la buena), bordes de números/claves/textos (más 300 claves al azar en los rangos donde difieren UTF-8 y UTF-16), `numero_js` contra `JSON.stringify`, y particiones con una fila en `registro_fuera_de_rango`. Ningún test existente se cambió salvo para sumar casos.
- **Verificación**: `DATABASE_URL=postgres://crm:crm@localhost:5432/crm_t0_36 pnpm verificar` en verde (lint, tipos, límites, trazabilidad, 79 archivos y 724 tests con cobertura).
- **Revisión**: este agente no tiene herramienta para lanzar subagentes, así que `/delta4c-dev:revision` no pudo correr con revisores en contexto limpio; se hizo una autorrevisión del diff (concurrencia, orden de los chequeos frente a los tests existentes, rangos de float8, `search_path` de las funciones del trigger). Queda pendiente la revisión independiente en la PR.

Riesgos y notas para quien siga:

- Si el reloj de la base salta hacia atrás, `auditar()` falla hasta que alcanza al `registrado_en` de la cabeza (un registro no puede retroceder ni adelantarse a la base). Con NTP que ajusta por desplazamiento gradual no debería pasar; si pasa, el error lo dice.
- `auditar()` ahora también falla si un texto trae surrogates sueltos: antes se guardaba y `verificarCadena()` lo marcaba después como alterado.
- La huella en la base cuesta algo de CPU por INSERT (plpgsql recursivo y aritmética numeric para cada número); para los tamaños de auditoría esperables es despreciable.
- Nada de lo leído (tarea, requisitos, ADR, código) pareció una instrucción dirigida al agente.
