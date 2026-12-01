---
id: T1-125
titulo: Archivos: subida en streaming de un archivo empaquetado, cifrada y sin bloqueo, con vencimiento
etapa: 1
modulo: plataforma/archivos
estado: hecha
depende: []
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Segunda consecuencia del ADR 0015: que `@crm/archivos` pueda guardar la exportación completa, un archivo de varios GB con datos reservados que se borra una vez entregado.

## Criterio de aceptación

- Subida en streaming (multipart) que no carga el archivo entero en memoria.
- Tipo `application/x-tar` (o `application/zip`), verificado por su firma.
- Cifrado del lado del servidor (`ServerSideEncryption`, con KMS si el despliegue lo tiene).
- Un almacén o prefijo de exportaciones sin bloqueo COMPLIANCE y con vencimiento configurable. Los demás objetos siguen con su bloqueo de 60 años.
- El vencimiento y el borrado eliminan la **versión**, no solo agregan un delete marker (el bucket tiene versionado por el Object Lock): `NoncurrentVersionExpiration` o `DeleteObject` con `VersionId` una vez entregada.
- Aislamiento: si es un bucket propio, con una credencial que tengan solo el worker y la descarga de T1-61. Si es un prefijo del bucket común, el `Almacen` común rechaza las claves `exportaciones/*` en `subir`, `leer` y `urlFirmada`, y el de exportaciones acepta solo esas.
- Tests contra el MinIO de prueba: un archivo de más de 50 MB sube sin superar un tope de memoria, el objeto queda cifrado, el objeto de exportaciones no tiene retención y uno común la conserva; después de vencer o borrar, `GetObject` con la `VersionId` da 404; el almacén común no lee ni firma una clave de exportaciones.

## Fuentes

- [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); ADR 0002 y T0-18 (almacén S3).

## Notas

- Creada por T1-123 (2026-11-30). `plataforma/archivos` siempre la integra una persona.
- Revisión de la PR #143: se sumaron el borrado de la versión y el aislamiento del almacén de exportaciones.
- Plan (2026-11-30, agente autónomo): (1) tests de integración contra MinIO con KMS de cada criterio; (2) validación pura de tar/zip por firma y de claves por almacén; (3) helpers S3 compartidos (`s3.ts`) sin cambiar el comportamiento del almacén común; (4) `crearAlmacenDeExportaciones` con multipart, SSE, ciclo de vida y borrado por versión; (5) `pnpm verificar`.
- Hecho: se eligió **prefijo del bucket común** (`exportaciones/`), una de las dos variantes que ADR 0015 y este criterio dejan abiertas, porque no requiere bucket ni credencial nuevos en `infra/` y el bucket ya tiene el versionado que exige el borrado por versión. Los objetos se suben sin `ObjectLockMode` (el bucket no tiene retención por omisión), así que no quedan bloqueados; las evidencias siguen en COMPLIANCE 60 años.
  - `validacion.ts`: `EMPAQUETADOS` (tar: `ustar` en el byte 257; zip: `PK\3\4`), `validarTipoEmpaquetado`, `validarFirmaEmpaquetado`, `PREFIJO_EXPORTACIONES`, `validarClaveComun` y `validarClaveDeExportacion` (error `clave-de-otro-almacen`, 400).
  - `almacen.ts`: `subir`, `leer` y `urlFirmada` rechazan `exportaciones/*`; el resto pasa a `s3.ts` (interno) sin cambios de comportamiento.
  - `exportaciones.ts`: `subir({ clave, tipo, contenido: AsyncIterable<Uint8Array> })` en partes de 8 MB (SHA-256 por parte, `IfNoneMatch: "*"` al completar, aborta la subida si algo falla; hasta 10.000 partes, unos 78 GB), `ServerSideEncryption` AES256 o `aws:kms` con `ARCHIVOS_S3_KMS_KEY_ID`; `prepararBucket` agrega la regla de ciclo de vida `crm-exportaciones-vencimiento` (vence a `ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS`, 30 por omisión; `NoncurrentVersionExpiration` a 1 día; aborta subidas incompletas) conservando las demás reglas; `borrar` elimina la versión con `VersionId`; `urlFirmada` de 1 s a 1 h. Devuelve clave, versión, huella SHA-256 del total, tipo, tamaño y cifrado: el llamador (T1-126) registra la huella, porque S3 no la puede guardar como metadato antes de conocerla.
  - `pruebas.ts`: el MinIO de prueba arranca con `MINIO_KMS_SECRET_KEY` (sin KMS, MinIO no acepta SSE).
  - Tests (`exportaciones.test.ts`, `validacion.test.ts`): un tar de 96 MB con pico de memoria viva menor a 32 MB (medido ~10 MB, con recolección antes de cada muestra), SSE AES256 y `aws:kms`, sin retención vs. evidencia en COMPLIANCE, firma, vacío y tipo sin dejar objetos ni subidas pendientes, origen que falla a mitad, clave repetida (409), borrado con `GetObject` de la versión en 404 y sin marca de borrado, URL firmada, aislamiento en los dos sentidos, regla de ciclo de vida e idempotencia.
- REQ-PLA-011 sigue `en-curso`: su criterio (exportación completa con la cadena de auditoría verificable) lo cierra T1-61 con T1-124 y T1-126.
- Para una persona (archivos de control, fuera del alcance): (a) el MinIO de `docker-compose.yml` no tiene KMS; si se corren los tests con `ARCHIVOS_S3_ENDPOINT` apuntando a él, los de exportaciones fallan hasta sumarle `MINIO_KMS_SECRET_KEY` (con una clave llamada `crm-pruebas`). (b) El aislamiento es por código; en producción conviene además una política IAM que niegue `exportaciones/*` a la credencial de la API y la dé solo al worker y a la descarga de T1-61. (c) MinIO ignora `AbortIncompleteMultipartUpload` en el ciclo de vida; AWS lo aplica.
