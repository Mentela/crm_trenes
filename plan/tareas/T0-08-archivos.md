---
id: T0-08
titulo: Archivos: S3 con bloqueo de objetos y huellas
etapa: 0
modulo: plataforma/archivos
estado: hecha
depende: [T0-01]
requisitos: [REQ-PLA-008]
requiere_humano: true
---

## Objetivo

Paquete `@crm/archivos`: subir, leer y firmar URLs sobre un bucket S3 con object lock (MinIO en `docker compose`), con huella SHA-256, tipo y tamaño validados. Los metadatos los guarda cada módulo.

## Criterio de aceptación

- REQ-PLA-008: un archivo subido devuelve su huella y queda en modo compliance
- REQ-PLA-008: sobrescribir o borrar una versión bloqueada falla
- Rechaza tipos no permitidos y tamaños sobre el límite

## Fuentes

- docs/adr/0002
- Técnico 17.2.2

## Notas

### Plan (variante autónoma de delta4c-dev:feature; la spec es este archivo)

1. Paquete `@crm/archivos` (`plataforma/archivos`) con `@aws-sdk/client-s3` y `@aws-sdk/s3-request-presigner` 3.1166.0 (cliente estándar, sirve para AWS S3 y MinIO sin atarse a un proveedor) y `@crm/nucleo` para los errores.
2. Tests primero: `validacion.test.ts` (tipo, firma del contenido, tamaño, clave, huella), `configuracion.test.ts` (variables de entorno) y `almacen.test.ts` (integración contra MinIO real, sin mocks).
3. Código mínimo: `validacion.ts` (puro), `configuracion.ts` (entorno), `almacen.ts` (`prepararBucket`, `subir`, `leer`, `urlFirmada`).
4. `pnpm verificar` con `DATABASE_URL=…/crm_t0_08` y MinIO levantado.

### Qué se hizo

- `subir({ clave, tipo, contenido })`: valida clave (`<modulo>/…` en minúsculas, sin `..`), tipo permitido (PDF, PNG, JPEG por omisión) **y** que el contenido empiece con la firma del formato, tamaño (> 0 y ≤ máximo, 50 MB por omisión). Calcula la huella SHA-256, la manda como `ChecksumSHA256` (S3 verifica lo recibido) y en el metadato `sha256`, y escribe con `ObjectLockMode: COMPLIANCE` + fecha de retención por objeto (no depende de la regla por omisión del bucket) e `If-None-Match: *` (una clave se escribe una sola vez → 409 `conflicto`). Devuelve `{ clave, version, huella, tipo, tamano, modoBloqueo, bloqueadoHasta }`; el módulo guarda eso en su esquema.
- `leer({ clave, version })`: siempre por versión exacta; recalcula la huella y falla con `huella-no-coincide` si no coincide con la registrada (o si el objeto no tiene huella). 404 si no existe.
- `urlFirmada({ clave, version, expiraEnSegundos })`: URL de descarga de la versión exacta, de 1 s a 1 h (5 min por omisión). No hay URL firmada de subida: saltearía la validación de tipo, tamaño y huella.
- `prepararBucket()`: crea el bucket con bloqueo de objetos si no existe y se niega a usar uno sin bloqueo.
- Retención por omisión: 21.915 días (~60 años, contrato 24.3.3: concesión + 10 años). En compliance se puede extender pero nunca acortar. Configurable con `ARCHIVOS_RETENCION_DIAS`.
- Errores: 415 `tipo-no-permitido` / `contenido-no-coincide`, 413 `archivo-demasiado-grande`, 400 `archivo-vacio` / `clave-invalida` / `expiracion-invalida`, 409 `conflicto`, 404 `no-encontrado`. Los errores de S3 que no son del cliente (credenciales, red) se propagan sin disfrazarse.
- Tests de REQ-PLA-008 contra MinIO: huella + modo compliance verificados con `GetObjectRetention`; borrar la versión, pasarla a governance o acortar la retención falla (AWS responde 403 AccessDenied, MinIO 400 "WORM protected"; el test acepta los dos y verifica que la versión sigue intacta); una escritura directa sobre la misma clave no altera la versión bloqueada; un bucket sin bloqueo no se usa ni recibe archivos. Los tests usan siempre el bucket `crm-pruebas-archivos` con retención de 1 día, aunque el entorno traiga otro bucket.
- Variables nuevas: `ARCHIVOS_S3_ENDPOINT`, `ARCHIVOS_S3_REGION`, `ARCHIVOS_S3_BUCKET`, `ARCHIVOS_S3_ACCESS_KEY_ID`, `ARCHIVOS_S3_SECRET_ACCESS_KEY`, `ARCHIVOS_RETENCION_DIAS`, `ARCHIVOS_TAMANO_MAXIMO_MB`, `ARCHIVOS_TIPOS_PERMITIDOS`.

### Pendiente para una persona (archivos de control, fuera del alcance de la tarea)

- **La imagen `minio/minio` ya no existe en Docker Hub** (`pull access denied … repository does not exist`), así que `docker compose --profile archivos up` falla. Se verificó con `cgr.dev/chainguard/minio:latest` (MinIO RELEASE.2026-11-23) mediante un override local de compose fuera del repo (`image: cgr.dev/chainguard/minio:latest`, `user: "0:0"` porque la imagen corre como 65532 y el volumen es de root). Hay que cambiar la imagen en `docker-compose.yml` (fijarla por digest) o elegir otra distribución.
- **CI no tiene MinIO**: `.github/workflows/ci.yml` solo levanta PostgreSQL, así que `almacen.test.ts` va a fallar en CI hasta sumar un servicio S3 (MinIO arrancado con `server /data`, puerto 9000, `MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD`) y pasar `ARCHIVOS_S3_ENDPOINT`, `ARCHIVOS_S3_ACCESS_KEY_ID` y `ARCHIVOS_S3_SECRET_ACCESS_KEY` como env del job. Los services de GitHub Actions no aceptan `command`, así que puede hacer falta un paso `docker run` en lugar de `services:`.
- `.env.example` no existe en el repo; documentar ahí las variables de arriba cuando se cree.
- La revisión con revisores en contexto limpio (`delta4c-dev:revision`) no se pudo lanzar desde este agente (sin herramienta de subagentes); se hizo una autorrevisión y la revisión independiente queda para el orquestador.
