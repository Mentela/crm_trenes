# Módulo de bienes e inmuebles

Paquete `@crm/bienes`, esquema `bienes`. Lleva el inventario de los bienes concesionados durante los 50 años de la concesión: el maestro de bienes con sus cinco clases y sus versiones, y el alcance territorial del anexo I (esta etapa); después, la carga inicial de los anexos 1 a 3 del PBCP, el informe conjunto de la transición, los movimientos, la ocupación y la vigilancia de los inmuebles, las explotaciones complementarias y el inventario final de la reversión. Requisitos: [plan/requisitos/BIE.md](../../plan/requisitos/BIE.md). Fuentes: contrato 1.1.1.20, 1.1.1.21, 1.1.1.73, 1.1.1.78 y 6.2.1; PBCG 3.2.2.1; circular 5, consulta 62.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests, cada una con su artículo: clases, tipos y su forma de ubicación, validación del alta, alcance del anexo I y corte de un día (`bienes.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica el evento (`bienes.ts`) |
| `src/http/` | `crearPluginDeBienes(dependencias)`: el plugin de Fastify que monta `apps/api`, con sus esquemas (`esquemas.ts`) |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/web/` | `paginas` que monta `apps/web` bajo `/modulos/bienes` (vacías por ahora: la web muestra la ficha del módulo) |
| `src/worker.ts` | `suscriptores` y `tareas` que registra `apps/worker` (vacías por ahora) |
| `src/contratos.ts` | Lo único que puede importar otro módulo: eventos, tipos públicos, las clases y los tipos de bien |

## Montaje

`crearPluginDeBienes({ db, consultasDeRed })` recibe de la app el Kysely de la base única y el puerto `ConsultasDeRed` de `@crm/red-ferroviaria/contratos`, que la app arma con `crearConsultasDeRed()` en su punto de composición (ADR 0009 §2). Opcionalmente, `reloj` (los tests lo fijan). Las migraciones se descubren solas (`./migraciones`), después de las de `@crm/red`.

## Maestro de bienes (REQ-BIE-001)

- **Clases** (contrato 1.1.1.20): `transferido` (bienes transferidos, 1.1.1.21), `instrumental` (instrumental de medición y control, técnico 18), `material` (materiales e insumos para obras, técnico 21), `incorporado` (en adición o reemplazo) y `resultante_de_obra`.
- **Tipos y ubicación**: el tipo dice cómo se ubica el bien. `vehiculo` y `maquina_vial` van por línea, sin ramal ni km (anexo 3 del PBCP); `inmueble`, por ramal y km, por coordenadas WGS84 o por los dos (anexo 2); `via`, `obra_de_arte`, `estacion`, `instalacion`, `instrumental`, `material` y `otro`, por ramal y km (la fuente de verdad de la red; las coordenadas se derivan). Interpretación (validar con el asesor): el pliego no trae un catálogo de tipos; este cubre los anexos y crece con una migración. Las coordenadas tienen que caer en la Argentina continental (latitud −56 a −21, longitud −74 a −53), para atajar latitud y longitud invertidas.
- **Alta**: rechaza un bien sin clase, línea, tipo, descripción o la ubicación de su tipo, con todas las faltas juntas en un 422 `bien-invalido`. La línea tiene que existir en la red (`linea-inexistente`) y el ramal ser de esa línea (`ramal-fuera-de-la-linea`), según `plataforma/red`.
- **Versiones**: cada cambio cierra la versión vigente (`vigenteHasta`) y agrega la siguiente con su autor y su fecha; la anterior queda como estaba. Una versión rige en `[vigenteDesde, vigenteHasta)`. La fecha es la del reloj de la app; si el reloj fuera para atrás, la versión nueva empieza cuando cierra la anterior (el historial no retrocede).
- **Inventario a una fecha**: con `fecha` (AAAA-MM-DD), el inventario tal como estaba al terminar ese día en la Argentina (UTC−3, corte exclusive a la medianoche siguiente): de cada bien, la versión que regía. Un bien que todavía no existía no aparece (404 por id).
- Un bien no se borra nunca; la baja con su motivo la trae REQ-BIE-009.

## Alcance del anexo I (REQ-BIE-008)

- Circular 5, consulta 62; PBCG 3.2.2.1 inc. 1 ap. a; contrato 6.2.1: los tramos que no están en el anexo I del PBCP no son de la concesión, salvo que el Concedente afecte otros bienes.
- Al dar de alta un bien con km, o al cambiar su línea, ramal, km o acto, el caso de uso pregunta `consultasDeRed.tramo(trx, { ramal, km, fecha })` con la fecha argentina de hoy y dentro de su transacción. Fuera de la concesión se rechaza con un 422 `fuera-del-anexo-i`, salvo que el bien lleve `actoDeAfectacion` (`referencia` y `fecha`, no futura). Si cae en un tramo, la versión guarda su `tramoId`.
- Un vehículo o una máquina vial (por línea) y un inmueble ubicado solo por coordenadas no tienen km que consultar: el puerto todavía no ubica coordenadas en la red. La capa geográfica de bienes con el estado de cada tramo la trae T1-45.

## Autorización

- El alta toma la empresa del usuario autenticado (un `empresaId` en el cuerpo se descarta) y exige `exigir(usuario, "escribir", { tipo, empresa, linea, ramal? })`: una línea o un ramal fuera de su alcance dan 404. Un bien por línea no tiene ramal: quien está restringido a algunos ramales no lo da de alta ni lo ve (misma semántica que `exigir`).
- Leer o editar por id carga el bien y llama `exigir` antes de tocarlo (404 si es de otra empresa, línea o ramal). La lectura a una fecha también exige la ubicación de esa versión.
- En una edición la empresa no cambia nunca (la base lo rechaza; un `empresaId` en el cuerpo se descarta); si cambian la línea o el ramal, también se exige escribir en la ubicación nueva. Con una `version` vieja, 409.
- Los listados filtran en SQL con `filtroDeAlcance` (`condicionDeAlcance` de `@crm/db`) sobre la empresa, la línea y el ramal de cada versión.

## Rutas

| Ruta | Permiso | Qué hace |
| --- | --- | --- |
| `GET /bienes/inventario` | leer `bienes.bien` | Inventario vigente o a una `fecha`, filtrado por el alcance en SQL y por `linea`, `ramal`, `clase` y `tipo`, en orden de id, paginado con cursor (`despuesDe`, `limite` hasta 200) |
| `POST /bienes/inventario` | escribir `bienes.bien` | Alta (201 con `location`); 404 fuera del alcance, 422 si no cumple o está fuera del anexo I |
| `GET /bienes/inventario/:id` | leer `bienes.bien` | La versión vigente o, con `fecha`, la que regía; 404 si no existe, es de otro alcance o no existía |
| `GET /bienes/inventario/:id/versiones` | leer `bienes.bien` | Todas las versiones, de la primera a la vigente, con autor y fecha |
| `PATCH /bienes/inventario/:id` | escribir `bienes.bien` | Cambio con `version`: crea la versión siguiente; 404, 409 o 422 |

## Datos

- `bienes.bienes`: la identidad de cada bien con `empresa_id`, `linea` y `ramal` actuales y el número de la versión vigente, con índice por los tres (contrato 7.2.10.2).
- `bienes.versiones_bien`: una fila por versión con todos los datos, `empresa_id`, `linea` y `ramal` (índice por los tres), el autor y la vigencia. Una sola vigente por bien; la empresa es la de su bien (clave foránea compuesta).
- La base rechaza `DELETE` y `TRUNCATE` en las dos (`bienes.rechazar_borrado()`, migración `0001-inalterabilidad.sql`), el cambio de empresa de un bien y todo `UPDATE` de una versión salvo cerrarla una vez; exige la ubicación según el tipo.
- `crm_app` tiene `select`, `insert` y `update`; nunca `delete`.
- REQ-BIE-001 no pide fecha de conservación propia: ningún registro se borra y el inventario revierte al Estado con la concesión. Si un requisito de bienes la pide, su tabla lleva `conservar_hasta` como en `ambiente`.

## Eventos que publica

Cada evento se publica con `publicar(trx, { tipo, version, datos })` de `@crm/eventos`, dentro de la transacción del caso de uso. Los tipos de TypeScript están en `src/contratos.ts` (`EVENTOS_DE_BIENES`). Un suscriptor de otro módulo valida los datos con su propio esquema y tolera campos de más (ADR 0009 §3); un cambio incompatible sube la versión y convive con la anterior hasta que todos los suscriptores migran.

Los instantes van en ISO 8601 con zona horaria; las fechas, como `AAAA-MM-DD`.

### `bienes.bien-registrado` · versión 1

Lo publica el alta de un bien en el maestro (REQ-BIE-001). Lo leen OBR (bienes resultantes de obras), REG (informes del inventario) y WEB (capa geográfica). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `bienId` | string | Id del bien (`bie_…`) |
| `empresaId` | string | Empresa dueña del registro (autorización por recurso, contrato 7.2.10.2) |
| `version` | number | Número de la versión (1 en el alta) |
| `clase` | `transferido` \| `instrumental` \| `material` \| `incorporado` \| `resultante_de_obra` | Clase del contrato 1.1.1.20 |
| `linea` | string | Código de la línea |
| `tipo` | string | Uno de los tipos del maestro (`via`, `inmueble`, `vehiculo`, …) |
| `descripcion` | string | Qué bien es |
| `ramal` | string \| null | Ramal; `null` en un bien por línea o un inmueble por coordenadas |
| `km` | number \| null | Progresiva con tres decimales; `null` cuando no hay ramal |
| `coordenadas` | `{ lat: number, lon: number }` \| null | Solo en un inmueble ubicado por coordenadas (WGS84) |
| `actoDeAfectacion` | `{ referencia: string, fecha: string }` \| null | Acto del Concedente que lo afecta fuera del anexo I (contrato 6.2.1) |
| `tramoId` | string \| null | Tramo del anexo I que contiene el km según RED; `null` sin km o si entró por el acto |
| `autor` | string | `usuario:<id>` de quien lo cargó |
| `vigenteDesde` | string | Instante desde el que rige la versión |

Reservados: ninguno.

### `bienes.bien-modificado` · versión 1

Lo publica cada cambio de un bien: una versión nueva (REQ-BIE-001). Datos: los mismos de `bienes.bien-registrado` con los valores de la versión nueva (`version` es su número y `autor` quien la creó), más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `cambios` | string[] | Los campos que cambiaron respecto de la versión anterior |

Reservados: ninguno.
