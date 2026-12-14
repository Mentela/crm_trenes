---
id: T1-217
titulo: Bienes: marca y conciliación de los PDF huérfanos del acta del inventario inicial y de sus comunicaciones
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-167, T1-205, T1-206]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Seguimiento bajo de la revisión de la PR #223 (T1-167, `88ef35c`), sesión del 2026-12-02. `cargarActaDelInventarioInicial` y `registrarComunicacionDeLaHuella` (`src/aplicacion/actaDelInventario.ts`) suben el PDF con `subirPdf` antes de abrir la transacción. Si la transacción falla después (por ejemplo, dos cargas del acta a la vez: la segunda da 409), el PDF queda en el almacén COMPLIANCE con su clave y nada en la base lo nombra (T1-167, Notas). No se puede borrar (retención COMPLIANCE, ADR 0002): se marca.

## Criterio de aceptación

- Antes de subir, el caso de uso registra en una transacción corta una **intención** del PDF (`pendiente`: inventario, empresa, línea, tipo `acta` o `constancia-de-envio`, clave, huella, tamaño, quién y cuándo), con la forma de las fotos pendientes de las observaciones (`fotos_de_observacion`, `0008-archivo-de-las-fotos.sql`, T1-135). La transacción que inserta el acta o la comunicación pasa la intención a `asentada`. Migración nueva, después de las de bienes que ya estén integradas (T1-167 trae la 0009; T1-175 y T1-204 suman las suyas; el número lo fija quien se integre última, porque varias ramas compiten por el siguiente), inalterable salvo esas transiciones (triggers) y de solo `select`/`insert`/`update` acotado para `crm_app`.
- Caso de uso `conciliarPdfsDelActa(deps)` en `src/aplicacion/` (con `db`, `almacen` y `reloj`) con el patrón de `conciliarFotosPendientes` (T1-206): toma en lotes las intenciones `pendiente` más viejas que una antigüedad mínima (constante con su motivo: más que lo que puede durar una carga con el `bodyLimit` de las actas), con `for update skip locked`, y consulta cada clave con `almacen.consultar` (T1-205):
  - el archivo está y ninguna fila de acta o comunicación lo nombra: pasa a `huerfana`, y la auditoría guarda la versión y la huella encontradas (el archivo queda en el almacén, ADR 0002);
  - el archivo está y una fila lo nombra (la transacción se confirmó pero la intención no pasó a `asentada`): pasa a `asentada`;
  - el archivo no está: pasa a `fallida`;
  - un error del almacén la deja `pendiente` para la próxima corrida y sigue con las demás (log sin contenido).
- Actor del sistema propio, como `ACTOR_DEL_INFORME_CONJUNTO`: por ejemplo `sistema:bienes.conciliar-pdfs-del-acta`.
- `src/worker.ts` exporta una fábrica (por ejemplo `crearTareaDeConciliarPdfsDelActa({ almacen, reloj? })`) que exige `consultar` al armar la tarea (error de configuración si falta), con su cron fuera de la hora en punto y zona `America/Argentina/Buenos_Aires`, como T1-206.
- La verificación del inventario (`verificarInventarioInicial`) no cambia por esto: un PDF huérfano no es parte del acta. `SPEC.md` documenta los estados de la intención.
- Tests contra PostgreSQL y MinIO reales, con `REQ-BIE-006` en el título: dos cargas del acta a la vez dejan una intención `asentada` y otra que la conciliación marca `huerfana`; una intención más nueva que la antigüedad mínima no se toca; las otras tres salidas de arriba; dos corridas en paralelo no concilian dos veces la misma intención; un almacén sin `consultar` hace fallar la fábrica.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #223 (T1-167), sesión del 2026-12-02: seguimiento bajo (PDF huérfanos si la transacción falla).
- REQ-BIE-006; contrato 5.4.2 y 34.3; ADR 0017 (A + D); ADR 0002 (COMPLIANCE); ADR 0003 (outbox).
- Verificado contra `origin/tarea/T1-167` (`88ef35c`): `modulos/bienes/src/aplicacion/actaDelInventario.ts` (`subirPdf`, línea 276; `cargarActaDelInventarioInicial`, línea 318; `registrarComunicacionDeLaHuella`, línea 401) y Notas de `plan/tareas/T1-167-bienes-firma-de-las-partes-y-huella-verificable-del-inventario-inicial.md` («Si la transacción falla después de subir el PDF…»). En `origin/desarrollo`: `plan/tareas/T1-206-bienes-conciliar-fotos-pendientes.md` y `T1-205-archivos-consultar-un-archivo-por-su-clave.md`.

## Notas

- Creada por T1-209 (2026-12-02). Humana: depende de T1-167, T1-205 y T1-206 (humanas; T1-206 porque trae `conciliarFotosPendientes` y la tarea programada de `src/worker.ts` que esta imita; ninguna automática depende de una humana, T0-30 inst. 9 y ADR 0012) y marca evidencia del acta del inventario inicial, que tiene efecto legal.
- Toca `src/worker.ts`, que trae T1-206: suma su fábrica junto a la de las fotos.
- El registro de la tarea en el worker es T1-218 (`apps/worker`).

### Plan y lo hecho (2026-12-14)

1. Migración `modulos/bienes/db/migraciones/0012-intenciones-de-los-pdf-del-acta.sql` (la siguiente a la 0011 de T1-204, ya integrada): tabla `bienes.intenciones_de_pdf_del_acta` (inventario, empresa, línea, tipo `acta` o `constancia-de-envio`, el acta o la comunicación que la va a nombrar, clave única, huella, tamaño, quién y cuándo, `estado`). Nace `pendiente` (trigger `intencion_de_pdf_nace_pendiente`); su único cambio es pasar a `asentada`, `huerfana` o `fallida` (trigger `intencion_de_pdf_se_concilia`); `rechazar_borrado` y `rechazar_truncate`; `crm_app` con `select`, `insert` y `update`.
2. `src/aplicacion/intencionesDePdfDelActa.ts`: `registrarIntencionDePdf` (transacción corta antes de subir, auditada como `registrar-intencion-de-pdf` sobre `bienes.pdf-del-acta/<id>`, no sobre el inventario: el cruce de la verificación no la ve) y `asentarIntencionDePdf` (en la transacción del acta o la comunicación, con la fila bloqueada; si la conciliación ya la marcó, 409 y no se registra nada). `cargarActaDelInventarioInicial` y `registrarComunicacionDeLaHuella` las usan.
3. `src/aplicacion/conciliacionDePdfsDelActa.ts`: `conciliarPdfsDelActa(deps)` con el patrón de `conciliarFotosPendientes`: una intención por transacción (`for update skip locked`), las `pendiente` registradas hace más de `ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS` (1 h, con su motivo), lote de 500, `almacen.consultar`: huérfana (archivo y ninguna fila; la auditoría guarda versión y huella encontradas), asentada (una fila la nombra), fallida (no está), pendiente ante un error del almacén (log sin contenido). Un objeto sin el metadato de la huella (`archivo-sin-huella`) cuenta como presente, sin versión ni huella. Actor `sistema:bienes.conciliar-pdfs-del-acta`.
4. `src/worker.ts`: `crearTareaDeConciliarPdfsDelActa({ almacen, reloj? })` (`bienes.conciliar-pdfs-del-acta`, minuto 37, `America/Argentina/Buenos_Aires`; `ConfiguracionInvalida` sin `consultar`). El registro en `apps/worker` sigue siendo T1-218.
5. `SPEC.md`: los estados de la intención, la conciliación y la tabla.
6. Tests (`REQ-BIE-006`, PostgreSQL y MinIO reales): `src/aplicacion/conciliacionDePdfsDelActa.test.ts` (dos cargas del acta a la vez con una barrera en `subir`: una asentada y otra que la conciliación marca huérfana; una más nueva que la antigüedad no se toca; fallida; asentada por la conciliación; error del almacén; dos corridas en paralelo; la verificación sigue `integro`; la fábrica sin `consultar`), y en `src/db/migraciones.test.ts` las transiciones, la clave única y el borrado; la lista exhaustiva de columnas `empresa_id`/`linea` suma la tabla nueva.

Verificación: `pnpm verificar` en verde (lint, tipos, límites, trazabilidad y 452 archivos / 4711 tests). Sin pantallas: sin e2e.

Revisión: en esta sesión no había herramienta para lanzar subagentes; la revisión de código y seguridad se hizo en la misma sesión con los roles de `revisor-codigo` y `revisor-seguridad`, sin hallazgos críticos ni altos. Límite conocido: las búsquedas por clave en `actas_de_inventario_inicial` y `comunicaciones_de_la_huella` no tienen índice (son tablas chicas: un acta por inventario y hasta 30 comunicaciones). REQ-BIE-006 ya estaba `hecho`.
