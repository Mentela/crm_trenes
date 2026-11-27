# Módulo de gestión ambiental

Paquete `@crm/ambiente`, esquema `ambiente`. Registra la línea de base ambiental previa a la TdP (puntos relevados y pasivos preexistentes, con sus fotos), y después el SGAS, las licencias, las inspecciones, los incidentes, los reportes y las auditorías ambientales, todo conservado durante la concesión y 10 años más. Requisitos: [plan/requisitos/AMB.md](../../plan/requisitos/AMB.md). Fuentes: contrato 19.4 y 24.3.3; circular 5, consulta 68; anexo IV 5.5.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests, cada una con su artículo: catálogo de pasivos (`catalogos.ts`), lectura del EXIF (`exif.ts`), captura de cada foto (`captura.ts`), reglas de la línea de base (`lineaDeBase.ts`) y fecha de conservación (`conservacion.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica el evento (`puntos.ts`, `pasivos.ts`) |
| `src/http/` | `crearPluginDeAmbiente(dependencias)`: el plugin de Fastify que monta `apps/api`, con sus esquemas (`esquemas.ts`) |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/web/` | Pantallas: `paginas` (descriptores de `@crm/ui`) que monta `apps/web` bajo `/modulos/ambiente` |
| `src/worker.ts` | `suscriptores` y `tareas` que registra `apps/worker` |
| `src/contratos.ts` | Lo único que puede importar otro módulo: eventos y tipos públicos |

## Montaje

`crearPluginDeAmbiente({ db, almacen, concesion })` recibe de la app:

- `db`: el Kysely de la base única.
- `almacen`: el almacén de `@crm/archivos` (S3 con bloqueo de objetos) donde quedan las fotos.
- `concesion`: `{ tomaDePosesion, finDeConcesion }`. La TdP es un instante (`Date`); el fin de la concesión, una fecha `AAAA-MM-DD`. Salen de la configuración de la app.

## Línea de base (REQ-AMB-001, REQ-AMB-002)

- **Punto**: línea, ramal y km (la fuente de verdad), descripción, fecha del relevamiento (anterior a la TdP) y al menos una foto. Las coordenadas en WGS84 y en la faja de POSGAR 07 que corresponde se derivan de `plataforma/red` a la fecha del relevamiento; un ramal sin eje a esa fecha, de otra línea o un km fuera del eje no entra (422).
- **Pasivo**: tipo de un catálogo cerrado (`basural`, `rezago_de_infraestructura`, `derrame`, `otro`; `otro` con descripción obligatoria), línea, ramal, km de inicio y fin, extensión estimada en metros, fecha del relevamiento y al menos una foto.
- **Fotos**: JPEG o PNG, hasta 20 por alta, en base64 en el cuerpo JSON. Se suben al almacén antes de abrir la transacción, con huella SHA-256 y bloqueo en modo compliance; el registro guarda clave, versión, huella, tamaño y la captura. La fecha, hora y posición de captura salen del EXIF del archivo (DateTimeOriginal, OffsetTimeOriginal o, si falta, hora argentina, y GPS) y lo que el archivo no trae, de `dispositivo` (lo que manda la PWA); nunca de la hora de carga. Sin fecha o sin posición, la foto no entra. Una foto tomada en la TdP o después se rechaza para la línea de base. Las fotos no se editan.
- Las faltas salen todas juntas en un 422 `linea-de-base-invalida` con `errores[]` por campo.

## Rutas

| Ruta | Permiso | Qué hace |
| --- | --- | --- |
| `GET /ambiente/linea-de-base/puntos` | leer `ambiente.punto-linea-base` | Listado filtrado por el alcance en SQL (`filtroDeAlcance`), por `linea` y `ramal`, paginado por id (`despuesDe`, `limite` hasta 200) |
| `POST /ambiente/linea-de-base/puntos` | escribir `ambiente.punto-linea-base` | Alta con fotos; la empresa es la del usuario y la línea y el ramal tienen que estar en su alcance |
| `GET /ambiente/linea-de-base/puntos/:id` | leer `ambiente.punto-linea-base` | Detalle con fotos y coordenadas; 404 si no existe o es de otro alcance |
| `PATCH /ambiente/linea-de-base/puntos/:id` | escribir `ambiente.punto-linea-base` | Edición con `version` (409 si es vieja); la empresa no cambia y la ubicación nueva también pasa por `exigir` |
| `GET`, `POST /ambiente/linea-de-base/pasivos`, `GET`, `PATCH /ambiente/linea-de-base/pasivos/:id` | `ambiente.pasivo-linea-base` | Lo mismo para los pasivos; el listado también filtra por `tipo` |

## Datos

- Todo registro del esquema rechaza `DELETE` y `TRUNCATE` en la base (`ambiente.rechazar_borrado()`, migración `0001-inalterabilidad.sql`) y lleva `conservar_hasta`: fin de la concesión más 10 años (contrato 24.3.3, REQ-AMB-021). Cada tabla nueva de registros lleva los dos triggers y esa columna.
- Cada tabla lleva `empresa_id` y, puntos y pasivos, `linea` y `ramal`, con índice (contrato 7.2.10.2). La base rechaza el cambio de `empresa_id` (`ambiente.empresa_inmutable()`) y cualquier `UPDATE` de una foto (`ambiente.rechazar_cambio()`).
- `crm_app` tiene `select`, `insert` y `update` sobre puntos y pasivos, y `select` e `insert` sobre fotos.

## Eventos que publica

Cada evento se publica con `publicar(trx, { tipo, version, datos })` de `@crm/eventos`, dentro de la transacción del caso de uso. Los tipos de TypeScript están en `src/contratos.ts` (`EVENTOS_DE_AMBIENTE`). Un suscriptor de otro módulo valida los datos con su propio esquema y tolera campos de más (ADR 0009 §3); un cambio incompatible sube la versión y convive con la anterior hasta que todos los suscriptores migran.

Ningún evento lleva datos personales ni el contenido de las fotos: de cada foto va su id, su huella y su hora de captura. Las fechas van en ISO 8601 con zona horaria, salvo `relevadoEl` y `conservarHasta` (`AAAA-MM-DD`). Los km son números con tres decimales.

### Campos comunes

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `empresaId` | string | Empresa dueña del registro (autorización por recurso, contrato 7.2.10.2) |
| `linea` | string | Línea |
| `ramal` | string | Ramal |
| `relevadoEl` | string | Fecha del relevamiento (`AAAA-MM-DD`) |
| `conservarHasta` | string | Fin de la concesión más 10 años (`AAAA-MM-DD`) |
| `fotos` | `{ fotoId, huella, tomadaEn, origenFecha }[]` | Fotos con su huella SHA-256 y su hora de captura; `origenFecha` es `archivo` o `dispositivo` |

### `ambiente.punto-de-linea-de-base-registrado` · versión 1

Lo publica el alta de un punto (REQ-AMB-001). Lo usan las versiones congeladas de la línea de base (T1-47) y su presentación a la AC. Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `puntoId` | string | Id del punto (`pto_…`) |
| `km` | number | Kilómetro |
| `descripcion` | string | Estado relevado |

Reservados: ninguno.

### `ambiente.punto-de-linea-de-base-actualizado` · versión 1

Lo publica cada edición de un punto. Datos: los mismos de `ambiente.punto-de-linea-de-base-registrado`, ya con el cambio, más `cambios` (string[]: los campos que cambiaron) y `version` (number: la versión del punto después del cambio).

Reservados: ninguno.

### `ambiente.pasivo-de-linea-de-base-registrado` · versión 1

Lo publica el alta de un pasivo (REQ-AMB-002). Lo usan las versiones congeladas de la línea de base y la exportación de pasivos (T1-47). Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `pasivoId` | string | Id del pasivo (`pas_…`) |
| `kmInicio` | number | Km de inicio |
| `kmFin` | number | Km de fin |
| `tipo` | `basural` \| `rezago_de_infraestructura` \| `derrame` \| `otro` | Catálogo cerrado (contrato 19.4.1; consulta 68) |
| `descripcion` | string \| null | Obligatoria si el tipo es `otro` |
| `extensionEstimadaM` | number | Extensión estimada en metros |

Reservados: ninguno.

### `ambiente.pasivo-de-linea-de-base-actualizado` · versión 1

Lo publica cada edición de un pasivo. Datos: los mismos de `ambiente.pasivo-de-linea-de-base-registrado`, ya con el cambio, más `cambios` (string[]) y `version` (number).

Reservados: ninguno.
