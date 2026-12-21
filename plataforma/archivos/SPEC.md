# @crm/archivos

Archivos en S3 con bloqueo de objetos en modo COMPLIANCE y huella SHA-256 (ADR 0002, como cita `src/almacen.ts`). Tres almacenes, cada uno con su alcance:

| Almacén | Entrada | Bucket | Claves |
| --- | --- | --- | --- |
| Común (evidencias) | `crearAlmacen` (`src/almacen.ts`) | `ARCHIVOS_S3_BUCKET` | Todas menos `exportaciones/` y `auditoria/anclas/` (`validarClaveComun`: `clave-de-otro-almacen`) |
| Exportaciones ([ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md)) | `crearAlmacenDeExportaciones` (`src/exportaciones.ts`) | El común, prefijo `exportaciones/` | Solo `exportaciones/` |
| Anclas de la auditoría ([ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md)) | `crearAlmacenDeAnclas` (`src/anclas.ts`) | `ARCHIVOS_ANCLAS_S3_BUCKET`, dedicado | Solo `auditoria/anclas/<secuencia>.json` |

## Plazo de `subir` en el almacén común (T1-309)

`subir(entrada, { signal })`: la señal es opcional (los dobles de `Almacen` de los módulos que no la reciben siguen compilando) y va como `abortSignal` al `PutObject`.

- **Con la señal ya abortada** no manda ningún pedido y lanza el motivo de la señal (`signal.reason`).
- **Abortar en marcha** corta el pedido en curso **y** los reintentos pendientes del cliente S3 (`crearClienteS3` usa `maxAttempts: 3` y `requestTimeout: 30_000`): el plazo de quien llama es el plazo real de la E/S, con los reintentos adentro si hay tiempo. `subir` rechaza con el `AbortError`.
- **Abortar no deshace nada.** Si el `PutObject` ya llegó al servidor, el objeto puede haber quedado escrito y retenido en COMPLIANCE igual. Quien llama trata el aborto como una **subida sin confirmar** (la concilia después con `consultar` o `versionesDe`), nunca como «no se subió».
- Sin señal, todo sigue igual: hasta `maxAttempts` intentos ante errores transitorios. Los reintentos se mantienen en el cliente porque sirven fuera de un plazo corto (fotos, actas del inventario); quien sube dentro de candados (el PDF de la constatación de `@crm/bienes`, T1-311) pasa su plazo como señal.

Tests: `src/almacen.test.ts`, `describe("subir con señal (T1-309)")` (señal abortada antes, contra MinIO; intentos contados por un S3 falso que responde 503, con el manejador HTTP y la estrategia de reintentos reales del SDK).

## Consulta de una clave en el almacén común (T1-283)

`consultar(clave)` devuelve, sin bajar el contenido, lo que hace falta para decidir si un objeto que llegó es una evidencia inalterable (lo consume la conciliación de fotos de `@crm/bienes`, T1-285). `null` solo si la clave no existe.

| Campo | De dónde sale | Qué significa |
| --- | --- | --- |
| `version`, `huella`, `tamano` | HeadObject (`VersionId`, metadato `sha256`, `ContentLength`) | Como antes. Sin metadato `sha256` válido lanza `archivo-sin-huella`. |
| `tipo` | HeadObject (`ContentType`) | El que guardó S3, sin normalizar: no el que validó `subir`. Quien concilia lo compara con el de su intención. |
| `modoBloqueo`, `bloqueadoHasta` | GetObjectRetention con el `VersionId` de la cabecera | `null` los dos solo si S3 responde `NoSuchObjectLockConfiguration` (la versión no tiene retención; probado contra MinIO). Cualquier otra falla (403 sin `s3:GetObjectRetention`, red) se propaga. No se leen de HeadObject: omite los dos campos tanto sin retención como sin permiso. |
| `modificadoEn` | HeadObject (`LastModified`) | Hora del servidor S3 al guardar la versión, truncada al segundo. Si falta, lanza. Es la referencia para medir la retención. |

`retencionMinimaDesde(desde)` (función pura de `AlmacenS3`): `desde` más `ARCHIVOS_RETENCION_DIAS`, redondeado hacia arriba al segundo, la misma fecha que `subir` pone. `retencionMinimaDesde(modificadoEn)` es la retención que `subir` habría puesto si la subida hubiera terminado en `modificadoEn`. Pero `subir` calcula `bloqueadoHasta` con su reloj **antes** del `PutObject`, y S3 fija `LastModified` al terminar de guardar: una subida legítima que termina en un segundo posterior al que `subir` redondeó (por la duración de la subida con sus reintentos o por el desfase entre el reloj de `subir` y el de S3) queda con `bloqueadoHasta` apenas menor que `retencionMinimaDesde(modificadoEn)`. Por eso quien concilia exige `modoBloqueo === "COMPLIANCE"` y `bloqueadoHasta >= retencionMinimaDesde(modificadoEn) - tolerancia`, sin leer la configuración por su cuenta, con una **tolerancia con nombre, suya** (por ejemplo `TOLERANCIA_DE_LA_RETENCION_MS` de `modulos/bienes`, T1-285) que cubra la duración de la subida con sus reintentos y el desfase de relojes, despreciable frente a la retención. Comparar sin tolerancia daría falsos rechazos. `@crm/archivos` no fija ni exporta la tolerancia: es una decisión de quien concilia.

La credencial que consulta necesita `s3:GetObject` (HeadObject) y `s3:GetObjectRetention`.

## Versiones de una clave del almacén común (T1-298)

`versionesDe(clave, { signal })` lista **todas** las versiones y marcas de borrado de una clave exacta. Distingue una clave que nunca llegó (lista vacía) de una con una marca de borrado encima de la versión retenida: un `DeleteObject` sin `VersionId` se admite aun en COMPLIANCE y deja una marca; para HeadObject la clave «no existe» y `consultar` da `null`, pero la versión sigue retenida (ADR 0002). Lo consume la conciliación del PDF del acta de `@crm/bienes` (ADR 0017, T1-299): un borrado es un indicio de manipulación, no un PDF que nunca llegó.

| Campo | De dónde sale | Qué significa |
| --- | --- | --- |
| `clave`, `version`, `modificado` | ListObjectVersions (`Key`, `VersionId`, `LastModified`) | Sin `Key`, `VersionId` o `LastModified`, lanza (una entrada sin clave no corta el listado en silencio). |
| `marcaDeBorrado` | Si la entrada vino en `DeleteMarkers` | Una marca no tiene contenido ni retención: no trae `retencion`. |
| `ultima` | `IsLatest` | La versión o marca que hoy está encima de la clave. |
| `retencion` (solo versiones) | GetObjectRetention con el `VersionId` | `{ estado: "bloqueada", modo, hasta }`; `{ estado: "sin-retencion" }` si S3 responde `NoSuchObjectLockConfiguration`; `{ estado: "sin-permiso" }` si responde 403 `AccessDenied` (la credencial no tiene `s3:GetObjectRetention`: la versión se lista igual y se dice que su retención no se pudo leer). Cualquier otra falla se propaga. |

- **Solo claves del almacén común** (`validarClaveComun`): `auditoria/anclas/` y `exportaciones/` dan `clave-de-otro-almacen` (400) sin llamar a S3.
- **Prefijo exacto, filtro por clave igual:** `Prefix` es la clave y se descartan las vecinas que la tienen de prefijo (`acta.pdf.firmado`). Como S3 lista por clave en orden y la clave exacta es la primera de su prefijo, el listado termina en la primera página que trae otra clave.
- **Paginación:** hasta el final, con la regla de terminación de T1-297 compartida con el almacén de anclas (`paginasDeVersiones` en `src/s3.ts`): un par `KeyMarker` + `VersionIdMarker` ya visto, o una página cortada sin marcador, lanzan (`Error` sin código).
- **Plazo:** con `signal` vencido no manda el pedido siguiente y lanza.
- **Orden:** el de cada página de S3, versiones antes que marcas; no es cronológico. Para saber qué está encima de la clave se usa `ultima`, no la posición.
- **Bucket inexistente:** `Error` sin código que nombra el bucket y `ARCHIVOS_S3_BUCKET`, con el error de S3 en `cause`; nunca lista vacía.
- **Tope de versiones (T1-315):** a lo sumo `MAXIMO_DE_VERSIONES_POR_CLAVE` (100) entradas por clave, **contando las marcas de borrado** (cada una es una entrada más del listado y alarga la paginación). `subir` escribe una sola vez por clave, así que una clave sana tiene una versión y a lo sumo una marca. Al pasar el tope, `versionesDe` lanza un `Error` común (no un `ErrorDeDominio`: nombra el bucket y no sale al cliente) con la propiedad `codigo` igual a `CODIGO_DE_VERSIONES_EXCEDIDAS` (`"versiones-excedidas"`, T1-357), exportada desde `@crm/archivos` junto con `esErrorDeVersionesExcedidas`, que lo reconoce por esa marca. Quien llama lo distingue de una falla del almacén (un 503, un bucket inexistente) por el código, nunca por el texto. El mensaje nombra la clave, el bucket y el tope; se lanza sin pedir la página siguiente y **antes** de leer ninguna retención. Nunca devuelve una lista truncada: quien concilia no lo confunde con una clave con menos versiones. Se suma a la terminación de `paginasDeVersiones`, no la reemplaza. Valor y comportamiento confirmados por delegación el 2026-12-15 (`plan/decisiones.md`).
- **Retenciones en serie (medido, T1-315):** una `GetObjectRetention` por versión con contenido (las marcas no la piden), una por una en el orden del listado. Se midió `versionesDe` contra el MinIO de `src/pruebas.ts` (mismo host, 4 núcleos), con versiones COMPLIANCE escritas directo, una corrida de calentamiento y 5 medidas: mediana de 1 versión ~5–7 ms, **10 versiones ~24 ms**, 50 versiones ~98–101 ms (dos tandas). El umbral para pasar a concurrencia acotada (4 pedidos en vuelo) es una mediana de más de `UMBRAL_DE_LA_LECTURA_EN_SERIE_MS` (250 ms) con 10 versiones: quedó diez veces por debajo, así que la lectura sigue en serie. Con el tope, el peor caso es de 100 retenciones (~200 ms contra este MinIO). Contra un S3 remoto la latencia por pedido es mayor: si a quien concilia no le alcanza el plazo, se vuelve a medir allí y se ajusta con una fila nueva en `plan/decisiones.md`.

Tests: `src/almacen.test.ts`, `describe("versionesDe")` (MinIO real; REQ-BIE-006) y `describe("tope de versiones por clave (T1-315)")` (S3 falso que lista las entradas del test y cuenta los pedidos; REQ-BIE-006).

### IAM

La credencial que llama (el worker, que concilia el acta) necesita `s3:ListBucketVersions` sobre el bucket de evidencias (`ARCHIVOS_S3_BUCKET`) y `s3:GetObjectRetention` sobre sus objetos. Sin `s3:ListBucketVersions` el listado falla con 403 y se propaga; sin `s3:GetObjectRetention` las versiones salen con `retencion: { estado: "sin-permiso" }`. Este cambio no toca `infra/`: la política vive en el despliegue (sección c de `plan/handoff-cierre.md`).

## Almacén de anclas (T1-287)

Guarda los anclajes `{ secuencia, huella }` de la cadena de auditoría. Lo escribe solo el worker y lo lee la API (ADR 0021, punto 2).

### Configuración (`configuracionDeAnclasDesdeEntorno`)

| Variable | Qué |
| --- | --- |
| `ARCHIVOS_ANCLAS_S3_BUCKET` | Obligatoria. Bucket dedicado con bloqueo de objetos; distinto de `ARCHIVOS_S3_BUCKET` (si son iguales, lanza). |
| `ARCHIVOS_ANCLAS_S3_ACCESS_KEY_ID` y `ARCHIVOS_ANCLAS_S3_SECRET_ACCESS_KEY` | Juntas. La credencial propia (worker: `s3:PutObject`, `s3:ListBucketVersions`, `s3:GetObjectVersion`; API: solo las dos de lectura; T1-289). Sin ellas, la cadena estándar del SDK; nunca la credencial de evidencias. |
| `ARCHIVOS_ANCLAS_S3_ENDPOINT`, `ARCHIVOS_ANCLAS_S3_REGION` | Opcionales; si faltan, `ARCHIVOS_S3_ENDPOINT` y `ARCHIVOS_S3_REGION` (no son secretas). |

La retención **no** se configura: es `RETENCION_DE_ANCLAS_DIAS` (contrato 24.3.3, la concesión más 10 años; ADR 0021, punto 7), nunca `ARCHIVOS_RETENCION_DIAS`.

### Operaciones

El almacén **no crea ni prepara el bucket**: no manda HeadBucket, CreateBucket ni GetObjectLockConfiguration. Sus únicas operaciones de S3 son estas tres. Todas aceptan `{ signal }` (el plazo lo pone la composición, ADR 0021, punto 5): con el plazo vencido, la operación se corta y lanza.

| Operación | S3 | Qué hace |
| --- | --- | --- |
| `listar()` | ListObjectVersions sobre `auditoria/anclas/`, paginando hasta el final, con un tope de páginas | Todas las versiones y marcas de borrado: `{ clave, version, marcaDeBorrado, modificado }` (`modificado` es el `LastModified` del servidor). No filtra: devuelve también las claves no canónicas. Decidir qué es manipulación es de `@crm/auditoria` (T1-288). |
| `leer({ clave, version })` | GetObject con `VersionId` | Los bytes y el `LastModified` de esa versión, nunca la última de la clave. Solo claves canónicas (`^auditoria/anclas/(0\|[1-9][0-9]*)\.json$` y entero seguro). Tope de `TAMANO_MAXIMO_DE_ANCLA` bytes, sin leer el resto. |
| `publicar({ secuencia, huella })` | PutObject con `If-None-Match: *`, `ObjectLockMode: COMPLIANCE` y la retención fija | Arma la clave canónica y el cuerpo `{ secuencia, huella }` y los valida antes de llamar a S3. |

### Errores

| Caso | Estado | `codigo` |
| --- | --- | --- |
| `publicar` con secuencia que no es entero seguro ≥ 0 o huella que no es SHA-256 hex en minúsculas (sin llamar a S3) | 400 | `ancla-invalida` |
| `publicar` de una clave que ya existe (412 de S3, o 409 `ConditionalRequestConflict` con otra escritura de la misma clave en curso; no deja segunda versión). Si el SDK reintenta un PutObject que ya había llegado, el reintento también da esto: quien publica (T1-290) lo trata como «ya publicada», no como éxito. | 409 | `ancla-ya-publicada` |
| `leer` de una clave fuera del prefijo o no canónica (sin llamar a S3) | 400 | `clave-de-ancla-invalida` |
| `leer` con versión vacía | 400 | `version-invalida` |
| `leer` de una clave o una versión que no existen (S3 da 404 `NoSuchKey` o `NoSuchVersion`), o del `VersionId` de una marca de borrado (S3 da 405; `@crm/auditoria` no debería leer las marcas: son manipulación) | 404 | `no-encontrado` |
| `leer`, `listar` o `publicar` en un bucket que no existe (S3 da 404 `NoSuchBucket`): error de configuración, no un anclaje que falta ni `ancla-ya-publicada` (T1-297). En `publicar` lo prueba un cliente falso, porque MinIO responde antes 400 `InvalidRequest` (T1-309) | se propaga (`Error` sin código que nombra el bucket y `ARCHIVOS_ANCLAS_S3_BUCKET`, con el error de S3 en `cause`) | — |
| `publicar` con un 403 `AccessDenied` (u otro error de S3 que no es 412, 409 `ConditionalRequestConflict` ni `NoSuchBucket`) | se propaga tal cual, sin envolver | — |
| Cualquier otra falla de S3 (permiso, red, plazo vencido antes de mandar o con el pedido ya enviado). Es el error del almacén que `leerAnclajes()` convierte en el 503 de anclajes no disponibles (ADR 0021, punto 3) | se propaga (el error de S3 o el `AbortError`) | — |
| `listar` cuando el servidor devuelve un marcador de página que ya había dado (el mismo que la anterior o uno que alterna, A, B, A…): se guardan todos los pares `KeyMarker` + `VersionIdMarker` vistos, así el listado siempre termina (T1-297) | se propaga (`Error` sin código) | — |
| `listar` cuando el servidor sigue con `IsTruncated` y un marcador distinto en cada página hasta pasar el tope de páginas (ver abajo, T1-309): pide exactamente el tope y lanza, sin pedir otra ni devolver un listado parcial | se propaga: `Error` común (no `ErrorDeDominio`, no llega al cliente) con `codigo = "anclas-excedidas"` (`CODIGO_DE_ANCLAS_EXCEDIDAS`), que nombra el bucket y el tope (T1-325) | `anclas-excedidas` (marca del `Error`, no estado HTTP) |
| `leer` de un objeto mayor que el tope | 500 | `ancla-demasiado-grande` |
| `publicar` en un bucket sin bloqueo de objetos (S3 rechaza los encabezados de bloqueo; no deja objeto). MinIO da lo mismo con un bucket inexistente: mira el bloqueo antes que el bucket | se propaga (400 `InvalidRequest` de S3) | — |

### Tope de páginas de `listar` (T1-309)

Los marcadores ya vistos cortan un servidor que repite o alterna marcadores, pero no uno que inventa un marcador **distinto** en cada página con `IsTruncated: true`: sin `signal`, ese listado no tendría fin ni cota de memoria. Por eso `listar` pide a lo sumo `MAXIMO_DE_PAGINAS_DE_ANCLAS` páginas (88) y, si la última sigue truncada, lanza.

De dónde sale: `@crm/auditoria` publica un anclaje por día (`PERIODO_DE_ANCLAJE_MS`, T1-288; se cita, no se importa) y el bucket los guarda durante la concesión más 10 años (`RETENCION_DE_ANCLAS_DIAS`, contrato 24.3.3): a lo sumo un anclaje por día de retención. Por 4 de margen (marcas de borrado, segundas versiones, claves no canónicas, anclajes más seguidos), dividido por las 1000 versiones por página de S3. Con `versionesPorPagina` menor, el tope es `maximoDePaginasDeAnclas(versionesPorPagina)`, calculado con ese valor.

Qué lanza (T1-325): un `Error` común con la propiedad `codigo = "anclas-excedidas"` (`CODIGO_DE_ANCLAS_EXCEDIDAS`, exportado), que nombra el bucket y el tope (`tope de N páginas`) y lleva en `cause` el corte interno de `paginasDeVersiones`. `esErrorDeAnclasExcedidas(error)` lo reconoce por esa marca. Sirve para distinguir el tope de una caída del almacén: un prefijo inundado de versiones o un servidor que no termina el listado es señal de manipulación del bucket, no de indisponibilidad; `@crm/auditoria` lo clasifica por la marca sin depender de este paquete (T1-326). No es `ErrorDeDominio` a propósito: llegaría a la respuesta HTTP con el nombre del bucket. La traducción la hace `listar`: `paginasDeVersiones` lanza `TopeDePaginasExcedido` (interno, `src/s3.ts`) solo si le pasan `maximoDePaginas`, y `versionesDe` del almacén común no lo pasa, así que lo que lanza no cambia. Los otros cortes del listado (marcador repetido, página cortada sin marcador, versión sin clave) siguen siendo `Error` sin código.

### Lo que el bucket no exige

`If-None-Match: *` lo pone el cliente; el bucket no lo exige. Un PutObject directo sin la condición apila una segunda versión sobre la misma clave (probado contra MinIO). Por eso la defensa que no depende de quién escribe es la lectura por versiones de `@crm/auditoria` (ADR 0021, punto 1). Contra MinIO, la condición sí se respeta en un bucket versionado con bloqueo.

Tests: `src/anclas.test.ts` (MinIO real, bucket creado por el test con la credencial de administración) y `src/validacion.test.ts` (prefijo reservado en el almacén común).
