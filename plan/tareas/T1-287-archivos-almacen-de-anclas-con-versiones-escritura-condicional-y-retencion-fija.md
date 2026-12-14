---
id: T1-287
titulo: Archivos: almacén de anclas en un bucket dedicado, con lectura por versiones, escritura condicional y retención fija de concesión más 10 años
etapa: 1
modulo: plataforma/archivos
estado: lista
depende: []
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Parte de `plataforma/archivos` del [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md), aceptado por delegación de Lorenzo el 2026-12-14 («A con enmiendas», revisión de la PR #301, T1-257): los anclajes de la cadena de auditoría (`{ secuencia, huella }` que publica `anclarCabeza()`) se guardan en un bucket propio con bloqueo COMPLIANCE, los escribe solo el worker y los lee la API. Hoy `@crm/archivos` (`src/almacen.ts`) sube y lee por clave y versión, sin listar, sin escritura condicional y con la retención de `ARCHIVOS_RETENCION_DIAS`. Esta tarea agrega el almacén de anclas que consumen [T1-288](T1-288-auditoria-leeranclajes-compartido-y-proveedor-perezoso-de-anclajes-en-verificarparaterceros.md) (a través de su puerto), [T1-290](T1-290-worker-anclar-la-cabeza-con-periodo-fijo-y-publicar-los-anclajes-en-el-almacen-de-anclas.md) y T1-257.

## Criterio de aceptación

- **Almacén de anclas aparte** (por ejemplo `crearAlmacenDeAnclas(config)` en `src/anclas.ts`, exportado desde `src/index.ts`), con su propia configuración de bucket y credencial (por ejemplo `ARCHIVOS_ANCLAS_S3_BUCKET`; la tarea fija los nombres y los documenta en `SPEC.md`), distinto del bucket de evidencias y del de exportaciones. **No crea ni prepara el bucket** (ADR 0021, punto 2): no llama a `asegurarBucketConBloqueo` (`src/s3.ts`, línea 63) ni a HeadBucket, CreateBucket o GetObjectLockConfiguration, porque las credenciales del worker y de la API no tienen `s3:ListBucket`, `s3:CreateBucket` ni `s3:GetBucketObjectLockConfiguration` sobre ese bucket; crearlo y comprobar su bloqueo es del administrador ([T1-289](T1-289-infra-bucket-de-anclas-con-compliance-y-politica-iam-propia.md)). Las únicas operaciones de S3 del almacén son ListObjectVersions, GetObject con `VersionId` y PutObject (con su retención). Solo trabaja bajo el prefijo `auditoria/anclas/` con claves `auditoria/anclas/<secuencia>.json` (secuencia entera ≥ 0, sin ceros a la izquierda); otra clave se rechaza.
- **Listar por versiones** (ADR 0021, punto 1): una función lista el prefijo con `ListObjectVersions`, paginando hasta el final, y devuelve **todas** las versiones y **todas** las marcas de borrado, cada una con clave, `VersionId`, si es marca de borrado y el `LastModified` que da el servidor. No filtra ni resume: decidir qué es manipulación es de `@crm/auditoria` (T1-288).
- **Leer por `VersionId`**: una función lee una versión con `GetObject` y su `VersionId` (GetObjectVersion), nunca la «última» por clave, con un tope de tamaño chico (un anclaje son unos 100 bytes; algo mucho mayor se rechaza sin leerlo entero) y devuelve los bytes y el `LastModified`.
- **Escribir sin reemplazar** (punto 2): `publicar` sube `application/json` con `PutObject` condicional (`If-None-Match: *`): si la clave ya existe, falla con un error propio (por ejemplo `ancla-ya-publicada`, 409) y no crea una segunda versión. Cada versión va con `ObjectLockMode: "COMPLIANCE"` y la retención del punto siguiente. Confirmar contra MinIO que la condición se respeta en un bucket versionado; si MinIO no la respeta, la PR lo dice y el test muestra qué pasa. En un bucket sin bloqueo de objetos, `publicar` falla (S3 rechaza los encabezados de bloqueo) y no deja objeto: es la defensa de la aplicación si el administrador no habilitó el bloqueo.
- **Retención fija en código** (punto 7): `// Contrato 24.3.3: conservar todo durante la concesión y 10 años desde la terminación.` Una constante del paquete (por ejemplo `RETENCION_DE_ANCLAS_DIAS`, no menor que `RETENCION_PREDETERMINADA_DIAS`, `src/configuracion.ts`, línea 9), que **no** se lee de `ARCHIVOS_RETENCION_DIAS` ni de ninguna variable de entorno.
- **Plazo por pedido** (punto 5): listar, leer y publicar aceptan un `AbortSignal` que pone la composición; si vence, la operación se corta y lanza.
- **Prefijo reservado en el almacén común** (punto 2): `validarClaveComun` (`src/validacion.ts`, línea 143) rechaza las claves bajo `auditoria/anclas/` con `clave-de-otro-almacen`, como hoy `exportaciones/`.
- Tests contra MinIO con `REQ-PLA-003` en el título: lista versiones y marcas de borrado (una marca hecha con un `DeleteObject` directo aparece como marca); lee una versión por `VersionId` aunque haya otra más nueva; `publicar` dos veces la misma clave falla la segunda sin segunda versión; `publicar` en un bucket versionado sin bloqueo falla y no deja objeto; con un cliente S3 que registra los comandos, el almacén no manda HeadBucket, CreateBucket ni GetObjectLockConfiguration; la versión publicada tiene COMPLIANCE y una fecha de retención de al menos la constante aunque `ARCHIVOS_RETENCION_DIAS` sea 1; una clave fuera del prefijo o con otra forma se rechaza; un plazo vencido corta; `validarClaveComun("auditoria/anclas/1.json")` da `clave-de-otro-almacen` (en `src/validacion.test.ts`, sumando un caso, sin cambiar los existentes).
- Ningún test existente se afloja. Nada cambia fuera de `plataforma/archivos`. `pnpm verificar` pasa.

## Fuentes

- [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md), Decisión, puntos 1, 2, 5 y 7; ADR 0002 (almacén con bloqueo COMPLIANCE); contrato 24.3.3; técnico 9.1.4.
- Verificado contra `origin/desarrollo` (`56a085b`): `plataforma/archivos/src/almacen.ts` (`crearAlmacen`, línea 96; `validarClaveComun` en las líneas 106, 150, 168 y 174), `src/validacion.ts` (`PREFIJO_EXPORTACIONES` y `validarClaveComun`, líneas 131 a 146), `src/configuracion.ts` (`RETENCION_PREDETERMINADA_DIAS`, línea 9; `ARCHIVOS_RETENCION_DIAS`, línea 57) y `src/s3.ts` (`asegurarBucketConBloqueo`, línea 63).

## Notas

- Creada el 2026-12-14 por T1-257, por la decisión del ADR 0021.
- **Humana:** `plataforma/archivos` es zona marcada (`docs/automatizacion.md`, «Decisiones humanas») y el almacén de anclas es lo que acredita la integridad de la cadena ante la CNRT (técnico 9.1.4 y 10.2). Ninguna tarea automática depende de ella (instrucción 9 de T0-30).
- El bucket de producción y sus políticas IAM (solo el worker escribe, sin borrado; la API solo `s3:ListBucketVersions` y `s3:GetObjectVersion`) son de [T1-289](T1-289-infra-bucket-de-anclas-con-compliance-y-politica-iam-propia.md) (`infra/`). Esta tarea no toca `infra/` ni `docker-compose.yml`: si los tests necesitan el bucket en el MinIO de `pnpm infra`, lo crean ellos con la credencial de administración de los tests (como los demás tests del paquete), nunca a través del almacén de anclas.
