# Módulo de acceso abierto y operadores

Paquete `@crm/acceso`, esquema `acceso`. Registra los operadores inscriptos en el RNOF con su marca de vinculación, sus solicitudes de acceso a la red y los convenios de circulación que las instrumentan, con el reloj de 60 días para firmarlos. Después suma el procedimiento y el convenio modelo versionados (T1-80), la capacidad, las ventanas y la fiscalización de los operadores. Requisitos: [plan/requisitos/ACC.md](../../plan/requisitos/ACC.md). Fuentes: contrato 1.1.1.115, 5.2.2, 5.2.4, 7.2.1.1, 7.2.3.4 y 7.2.5.1; técnico 2.1.1.8 y 5.1 a 5.4; circular 4, modificación 1.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests, cada una con su artículo: catálogos (`catalogos.ts`), alta, marca e inscripción vigente de un operador (`operadores.ts`), separación de funciones (`separacion.ts`), reloj y contenido del convenio (`convenios.ts`) y conservación (`conservacion.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica el evento (`operadores.ts`, `solicitudes.ts`, `convenios.ts`) |
| `src/http/` | `crearPluginDeAcceso(dependencias)`: el plugin de Fastify que monta `apps/api`, con sus esquemas (`esquemas.ts`) |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/worker.ts` | `suscriptores` y `tareas` que registra `apps/worker` (vacías por ahora) |
| `src/contratos.ts` | Lo único que puede importar otro módulo: eventos y tipos públicos |

## Montaje

`crearPluginDeAcceso({ db, concesion, reloj? })` recibe de la app:

- `db`: el Kysely de la base única.
- `concesion`: `{ empresa, tomaDePosesion, finDeConcesion }`. `empresa` es la de la concesionaria en la identidad (el claim `empresa` de sus usuarios); la TdP es un instante (`Date`); el fin de la concesión, una fecha `AAAA-MM-DD`. Salen de la configuración de la app.
- `reloj`: opcional, el `Reloj` de `@crm/nucleo` (los tests fijan la hora).

## Reglas

- **Operador** (REQ-ACC-001; contrato 1.1.1.115 y 7.2.1.1): empresa del operador (`operadorEmpresaId`, la del claim `empresa` de sus usuarios), razón social, línea de la red e inscripción en el RNOF con número, fecha (`inscriptoEl`), constancia y vencimiento opcional (`venceEl`). Uno por empresa y línea (409 si se repite).
- **Marca de vinculación** (contrato 7.2.3.4): «vinculado» con su causa (`concesionario`, `controlada`, `controlante`, `mismo_grupo`, `ex_integrante_del_oferente`) o «no vinculado» sin causa, siempre con fecha de vigencia y fundamento. Cada cambio queda en el historial del operador (`acceso.vinculaciones`, que no se modifica) y en la auditoría con su vigencia y su fundamento; una marca nueva no rige antes que la vigente.
- **Inscripción vigente**: rige desde `inscriptoEl` hasta `venceEl` inclusive. Una solicitud de una empresa sin operador dado de alta, con el alta sin confirmar o sin inscripción vigente a la fecha **se recibe**, pero aprobarla es un 422 `operador-sin-inscripcion-vigente`; su rechazo lleva el motivo `sin-inscripcion-vigente` y el fundamento cita la falta.
- **Solicitud** (técnico 5.4.1): la presenta un usuario con rol `operador` (o `concesionario`, si la concesionaria se inscribió como operador). La empresa del operador sale del usuario autenticado, nunca del cuerpo; la línea tiene que estar en su alcance (404 si no) y en la red. Se aprueba o se rechaza una sola vez (409 después); la base no deja que una solicitud resuelta cambie.
- **Reloj de 60 días** (técnico 5.4.2.1): aprobar abre un reloj de 60 días corridos (`@crm/plazos`, vence al final del día 60 en hora argentina). Lo cumple el registro del convenio, con la fecha de la firma de la segunda parte: firmado hasta el día 60, a tiempo; después, cumplido tarde. La solicitud lo muestra en `plazoDelConvenio` (`en_curso`, `por_vencer`, `vencido` o `cumplido`, y `aTiempo`).
- **Convenio** (contrato 7.2.5.1; técnico 2.1.1.8 y 5.4.2.3): de una solicitud aprobada, uno solo, firmado por las dos partes con su fecha (no antes de la aprobación ni después de hoy), con las cláusulas de acceso, seguridad y mantenimiento, peaje y resolución de conflictos, y la versión del convenio modelo que usa (`modeloVersion`, un dato hasta que T1-80 versione el modelo). Las faltas salen juntas en un 422 `convenio-invalido`. Firmado en la transición (antes de la TdP), rige desde la TdP (contrato 5.2.2 inc. 4 y 5.2.4); si no, desde su firma. La base no deja modificarlo.

## Separación de funciones

El operador solo crea y lee sus solicitudes. El alta de un operador, la confirmación de un alta, el cambio de la marca, aprobar o rechazar una solicitud y registrar un convenio exigen, en el caso de uso, el rol `concesionario` y que la empresa del usuario no sea la del operador (403 `prohibido` o `conflicto-de-interes`). `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe.

Si el operador es la propia concesionaria (`operadorEmpresaId` igual a `concesion.empresa`; contrato 7.2.3.4 y circular 4, modificación 1), la empresa es la misma por definición y la condición pasa a ser de dos personas:

- su alta entra pendiente (`altaConfirmada: false`) y la confirma otro usuario concesionario (`POST /acceso/operadores/:id/confirmacion`); hasta entonces sus solicitudes no se aprueban;
- su marca es «vinculado» por la causa `concesionario` y no cambia (422 `marca-fija`);
- aprobar, rechazar y registrar el convenio de una solicitud los hace un usuario concesionario distinto de quien la cargó (403 `misma-persona`).

Es una regla de conflicto de interés en el acceso abierto: la valida una persona en la PR de T1-59.

## Rutas

| Ruta | Permiso | Qué hace |
| --- | --- | --- |
| `GET /acceso/operadores` | leer `acceso.operador` | Listado filtrado por el alcance en SQL, por `linea` y `vinculado`, paginado por id (`despuesDe`, `limite` hasta 200) |
| `POST /acceso/operadores` | escribir `acceso.operador` | Alta con inscripción y marca (concesionario de otra empresa) |
| `GET /acceso/operadores/:id` | leer `acceso.operador` | Detalle con el historial de la marca; 404 si es de otro alcance |
| `POST /acceso/operadores/:id/confirmacion` | escribir `acceso.operador` | Confirmación del alta de la concesionaria por un segundo usuario |
| `POST /acceso/operadores/:id/vinculacion` | escribir `acceso.operador` | Cambio de la marca con vigencia y fundamento |
| `GET /acceso/solicitudes` | leer `acceso.solicitud` | Listado por alcance, `linea` y `estado`, paginado por id |
| `POST /acceso/solicitudes` | escribir `acceso.solicitud` | Solicitud del operador autenticado |
| `GET /acceso/solicitudes/:id` | leer `acceso.solicitud` | Detalle con el reloj de 60 días; 404 si es de otro operador |
| `POST /acceso/solicitudes/:id/aprobacion` | escribir `acceso.solicitud` | Aprueba y abre el reloj |
| `POST /acceso/solicitudes/:id/rechazo` | escribir `acceso.solicitud` | Rechaza con su motivo (`fundamento` en el cuerpo) |
| `GET /acceso/convenios` | leer `acceso.convenio` | Listado por alcance y `linea`, paginado por id |
| `POST /acceso/convenios` | escribir `acceso.convenio` | Registra el convenio firmado de una solicitud aprobada |
| `GET /acceso/convenios/:id` | leer `acceso.convenio` | Detalle con su plazo; 404 si es de otro operador |

Los listados filtran en SQL por el alcance del usuario sobre `operador_empresa_id` y `linea` (contrato 7.2.10.2): el operador ve lo suyo. El acceso abierto no se asigna por ramal, así que un usuario restringido a ramales no ve estos registros. Las rutas por id cargan el registro y llaman `exigir(usuario, accion, { tipo, id, empresa: operadorEmpresaId, linea })` antes de leer o escribir.

## Datos

- Toda tabla rechaza `DELETE` y `TRUNCATE` en la base (`acceso.rechazar_borrado()`, migración `0001-inalterabilidad.sql`) y lleva `conservar_hasta`: fin de la concesión más 10 años (contrato 24.3.3). Cada tabla nueva de registros lleva los dos triggers y esa columna.
- Cada tabla lleva `empresa_id` (empresa del usuario que registró), `operador_empresa_id` y `linea`, con índice (contrato 7.2.10.2). La base rechaza el cambio de cualquiera de los tres (`acceso.empresas_inmutables()`), el cambio de una solicitud resuelta (`acceso.solicitud_resuelta_inmutable()`) y cualquier `UPDATE` del historial de la marca o de un convenio (`acceso.rechazar_cambio()`). Las reglas de la marca (causa si y solo si vinculado; la concesionaria, vinculada por ser el concesionario) y las cláusulas del convenio también están como `check`.
- `crm_app` tiene `select`, `insert` y `update` sobre operadores y solicitudes, y `select` e `insert` sobre vinculaciones y convenios.

## Eventos que publica

Cada evento se publica con `publicar(trx, { tipo, version, datos })` de `@crm/eventos`, dentro de la transacción del caso de uso. Los tipos de TypeScript están en `src/contratos.ts` (`EVENTOS_DE_ACCESO`). Un suscriptor de otro módulo valida los datos con su propio esquema y tolera campos de más (ADR 0009 §3); un cambio incompatible sube la versión y convive con la anterior hasta que todos los suscriptores migran.

Ningún evento lleva datos personales. Las fechas van en ISO 8601 con zona horaria, salvo las que terminan en `El`, `vigenteDesde` y `conservarHasta` (`AAAA-MM-DD`).

### Campos comunes

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `empresaId` | string | Empresa del usuario que registró el recurso |
| `operadorEmpresaId` | string | Empresa del operador (autorización por recurso, contrato 7.2.10.2) |
| `linea` | string | Línea |

### `acceso.operador-registrado` · versión 1

Lo publica el alta de un operador (REQ-ACC-001). Datos: los campos comunes más `operadorId`, `razonSocial`, `inscripcion` (`{ numero, inscriptoEl, venceEl }`), `vinculacion` (`{ vinculado, causa, vigenteDesde, fundamento }`), `esLaConcesionaria` (boolean), `altaConfirmada` (boolean: `false` mientras el alta de la concesionaria espera al segundo usuario) y `conservarHasta`.

Reservados: ninguno.

### `acceso.alta-de-operador-confirmada` · versión 1

Lo publica la confirmación del alta de la concesionaria como operador. Datos: los campos comunes más `operadorId` y `confirmadaEn`.

Reservados: ninguno.

### `acceso.vinculacion-cambiada` · versión 1

Lo publica cada cambio de la marca de vinculación (REQ-ACC-001; contrato 7.2.3.4). Lo usan la neutralidad en la asignación de ventanas y los informes a la AR. Datos: los campos comunes más `operadorId`, `anterior` (`{ vinculado, causa, vigenteDesde }`), `vinculacion` (la marca nueva, con su fundamento) y `version` (la del operador después del cambio).

Reservados: ninguno.

### `acceso.solicitud-recibida` · versión 1

Lo publica cada solicitud de acceso. Datos: los campos comunes más `solicitudId`, `recibidaEn` y `conservarHasta`.

Reservados: ninguno.

### `acceso.solicitud-aprobada` · versión 1

Lo publica la aprobación de una solicitud (REQ-ACC-005). Lo usan los avisos del reloj del convenio. Datos: los campos comunes más `solicitudId`, `aprobadaEn` y `convenioVenceEl` (último día de los 60 corridos para firmar).

Reservados: ninguno.

### `acceso.solicitud-rechazada` · versión 1

Lo publica el rechazo de una solicitud. Datos: los campos comunes más `solicitudId`, `rechazadaEn`, `motivo` (`sin-inscripcion-vigente` \| `fundado`) y `fundamento`.

Reservados: ninguno.

### `acceso.convenio-registrado` · versión 1

Lo publica el registro de un convenio de circulación firmado (REQ-ACC-005). Lo usan el peaje y la programación del tráfico. Datos: los campos comunes más `convenioId`, `solicitudId`, `operadorId`, `firmadoEl`, `vigenteDesde`, `modeloVersion`, `firmadoATiempo` (boolean: dentro de los 60 días) y `conservarHasta`.

Reservados: ninguno.
