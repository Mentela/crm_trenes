---
id: T1-290
titulo: Worker: anclar la cabeza con período fijo, leyendo antes los anclajes publicados, y publicar cada anclaje en el almacén de anclas
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-277, T1-287, T1-288, T1-289]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Parte de `apps/worker` del [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md), aceptado por delegación de Lorenzo el 2026-12-14 («A con enmiendas», revisión de la PR #301, T1-257). Hoy `anclarCabeza()` (`plataforma/auditoria/src/verificar.ts`, línea 135) solo la llaman los tests: no hay anclas publicadas en producción. Esta tarea la compone en el worker con un período fijo y publica cada anclaje en el almacén de anclas de [T1-287](T1-287-archivos-almacen-de-anclas-con-versiones-escritura-condicional-y-retencion-fija.md), del que lo lee la API (T1-257).

## Criterio de aceptación

- **Tarea programada con período fijo** (`src/tareas.ts`, cron de pg-boss), con el período de [T1-288](T1-288-auditoria-leeranclajes-compartido-y-proveedor-perezoso-de-anclajes-en-verificarparaterceros.md) (`PERIODO_DE_ANCLAJE_MS` o como se llame) y un comentario que lo cite: `// ADR 0020, punto 4: periodicidad fija que no depende del contenido; nunca a raíz de un pedido de una autoridad.` Una sola instancia ancla por pasada (el cron de pg-boss ya lo garantiza; `src/tareas.ts`, línea 3).
- **Leer antes de anclar** (ADR 0021, punto 4): cada pasada lee los anclajes con `leerAnclajes()` de `@crm/auditoria` sobre el almacén de anclas, y se los pasa a `anclarCabeza()` en `opciones.anclajes` (ADR 0020, opción C, punto 1.1: verificar contra los anclajes anteriores). Si no puede leerlos (almacén caído, plazo vencido) o `leerAnclajes()` detecta una manipulación (también una clave no canónica, como `auditoria/anclas/007.json`, o más de una clave por secuencia: la misma regla de clave que la API, ADR 0021, punto 1), **no ancla**, deja un `error` en el log y alerta. **No** aplica la regla de antigüedad de la verificación para terceros (`exigirAnclajesAlDia`, T1-288): con anclajes viejos (por ejemplo, después de estar caído) ancla si la cadena verifica contra ellos, que es como vuelven a estar al día (ADR 0021, puntos 3 y 4). **Con la lista vacía** (ADR 0021, punto 4): si la cadena no tiene ningún registro de ancla (`primerRegistroDeAncla` da `null`, T1-288), ancla y publica como siempre; si ya tiene uno (falló la primera publicación), verifica la cadena entera y, si verifica, vuelve a publicar el `{ secuencia, huella }` del registro de ancla más antiguo, leído con `primerRegistroDeAncla` **en la misma transacción de solo lectura (`repeatable read`)** en la que verificó la cadena (la misma foto: lo publicado es lo verificado) con el PutObject condicional, **sin** agregar un registro de ancla en esa pasada, y deja un `error` en el log con la alerta. Si la cadena no verifica o el PutObject condicional da `ancla-ya-publicada`, no publica, no ancla y alerta.
- **Alertas de la ventana de exposición** (ADR 0021, punto 4 y «Límites», tercera revisión de la PR #301): (1) si la lista **no** está vacía y la cadena **no verifica** contra ella, no ancla y alerta (`error` en el log y el aviso del despliegue); (2) si entre el `LastModified` del anclaje de mayor secuencia y la pasada actual pasó **más de un período**, alerta y pasa el hueco a `anclarCabeza()` (opción `hueco` de T1-288) para que quede anotado en el registro de ancla. Cita: `// ADR 0021, Límites: ventana de exposición de un período más el atraso.`
- **Publicar** (punto 2): el `publicar` que recibe `anclarCabeza()` sube `{ secuencia, huella }` del registro de ancla (ADR 0020, opción C: el registro con sal de 32 bytes que `anclarCabeza()` agrega y confirma antes de publicar) a `auditoria/anclas/<secuencia>.json` con el `PutObject` condicional del almacén de anclas. El cuerpo es exactamente `{ secuencia, huella }`: nunca la sal ni otro campo del registro (ADR 0020, punto 3).
- **Si publicar falla** (punto 3): la pasada deja un `error` en el log con la secuencia (sin la huella ni la sal) y alerta por el canal de avisos que tenga el worker; no reintenta con otra clave. El registro de ancla queda sin publicar y lo cubre el ancla siguiente (ADR 0020, punto 1.3); si era el primero, la pasada siguiente lo vuelve a publicar (criterio «Con la lista vacía»).
- **Credenciales y plazo**: la credencial S3 del worker para el almacén de anclas es la de T1-289, aparte de la de evidencias y exportaciones, y es la única que escribe en el bucket; además de PutObject tiene List (`s3:ListBucketVersions`) y `s3:GetObjectVersion`, que necesita para leer antes de anclar (ADR 0021, punto 4); las operaciones de S3 llevan un plazo propio (constante con su motivo).
- Tests con `REQ-PLA-003` en el título, contra PostgreSQL y MinIO reales: una pasada con la cadena íntegra publica un objeto con el `{ secuencia, huella }` del registro de ancla, con COMPLIANCE; con el almacén que falla al leer, no se agrega registro de ancla a la cadena ni se publica nada; con una marca de borrado en el prefijo, no ancla; con una clave no canónica en el prefijo (escrita con un cliente S3 directo), no ancla; con el último anclaje de más de dos períodos y la cadena íntegra, ancla y publica; **falla la primera publicación y la pasada siguiente vuelve a publicar ese registro de ancla, sin agregar otro, y la que sigue ancla y publica** (tres pasadas, con un almacén que falla el primer PUT); con la lista vacía, registros de ancla en la cadena y la cadena alterada, no publica ni ancla; con la lista vacía y el PutObject condicional que da `ancla-ya-publicada`, no ancla; si `publicar` falla, queda el `error` en el log y la alerta; la tarea está registrada con el período fijo (en `src/composicion.test.ts`, sumando la expectativa de la tarea nueva sin quitar ninguna).
- Tests con `REQ-PLA-003` de las alertas: con la lista no vacía y la cadena alterada, no ancla, no publica y alerta; con el último anclaje a más de un período, alerta y el registro de ancla nuevo trae el hueco; en el camino de lista vacía, un registro agregado a la cadena después de abrir la foto no cambia lo que se publica.
- Ningún test existente se afloja. Nada cambia fuera de `apps/worker`. `pnpm verificar` pasa.

## Fuentes

- [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md), Decisión, puntos 2, 3, 4 y 9, y «Riesgos»; ADR 0020 (PR #299, rama `tarea/T1-277`), aceptado por delegación con la opción C (puntos 1, 3 y 4); ADR 0018 (rol del worker); técnico 9.1.4 y 9.2.5; contrato 24.3.3; REQ-PLA-003.
- Verificado contra `origin/desarrollo` (`56a085b`): `plataforma/auditoria/src/verificar.ts` (`anclarCabeza`, línea 135), `apps/worker/src/tareas.ts` (cron de pg-boss, líneas 1 a 3 y `registrarTareas`, línea 74) y `apps/worker/src/composicion.ts`.

## Notas

- Creada el 2026-12-14 por T1-257, por la decisión del ADR 0021.
- **Humana:** depende de T1-277, T1-287, T1-288 y T1-289, todas humanas (instrucción 9 de T0-30: una automática no puede depender de ellas), y compone lo que acredita la integridad de la cadena ante la CNRT.
- **Ajuste por la segunda revisión de la PR #301 (2026-12-14, sobre `4945196`), por delegación de Lorenzo:** el worker usa la misma regla de clave que la API (la de `leerAnclajes()`) y no aplica la de antigüedad (ADR 0021, puntos 1, 3 y 4).
- Qué hacer ante la alerta (revisar la cadena, el almacén y quién tuvo acceso) es operación; si hace falta un procedimiento escrito, va al runbook del despliegue.
