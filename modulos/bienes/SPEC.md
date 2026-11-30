# Módulo de bienes e inmuebles

Paquete `@crm/bienes`, esquema `bienes`. Lleva el inventario de los bienes concesionados durante los 50 años de la concesión: el maestro de bienes con sus cinco clases y sus versiones, el alcance territorial del anexo I y la carga inicial de los anexos 1 a 3 del PBCP (esta etapa); después, el informe conjunto de la transición, los movimientos, la ocupación y la vigilancia de los inmuebles, las explotaciones complementarias y el inventario final de la reversión. Requisitos: [plan/requisitos/BIE.md](../../plan/requisitos/BIE.md). Fuentes: contrato 1.1.1.20, 1.1.1.21, 1.1.1.73, 1.1.1.78, 5.2.7 y 6.2.1; PBCG 3.2.2.1; PBCP de cada línea, art. 3.1 y anexos 1 a 3; circular 2, consulta 34; circular 5, consultas 62 y 111.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests, cada una con su artículo: clases, tipos y su forma de ubicación, validación del alta, alcance del anexo I y corte de un día (`bienes.ts`); lectura de los anexos 1 a 3, coordenadas en grados, minutos y segundos, claves de duplicado y consulta 111 (`anexos.ts`); relevamiento del informe conjunto y su reloj de 120 días (`relevamiento.ts`); zona, carácter y estado de ocupación de los inmuebles (`ocupacion.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica el evento (`bienes.ts`; la importación de los anexos, `anexos.ts`; el relevamiento, `relevamientos.ts`; la ocupación, `ocupaciones.ts`; los avisos del reloj del informe conjunto, `informeConjunto.ts`) |
| `fixtures/anexos/` | Extractos de los anexos 1 a 3 del PBCP Belgrano transcriptos a planilla, para los tests (hay que cotejarlos con el PDF antes de usarlos como dato) |
| `src/http/` | `crearPluginDeBienes(dependencias)`: el plugin de Fastify que monta `apps/api`, con sus esquemas (`esquemas.ts`) |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/web/` | `paginas` que monta `apps/web` bajo `/modulos/bienes`: el inventario a una fecha (`/`), el relevamiento (`/relevamiento`) y la capa geográfica (`/capa`), con su lógica pura en `modelo.ts` y sus consultas en `api.ts` |
| `src/worker.ts` | `suscriptores` y `tareas` que registra `apps/worker` (vacías) y `crearTareasDeBienes({ firmaDelContrato })`, con el reloj del informe conjunto |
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
- Un vehículo o una máquina vial (por línea) y un inmueble ubicado solo por coordenadas no tienen km que consultar: el puerto todavía no ubica coordenadas en la red.
- **Capa geográfica de bienes** (`capaDeBienes`, `GET /bienes/capa`): cada bien vigente (o a una `fecha`) ubicado por ramal y km que el usuario puede ver (alcance filtrado en SQL, como el inventario), con el tramo del anexo I en que cae y su estado según `consultasDeRed.tramo` a esa fecha (por omisión, hoy en la Argentina): `en_operacion` (en operación o a la demanda), `sin_operacion` (sin operación, sin circulación o clausurado), `en_traspaso`, `fuera_de_la_concesion` (con su acto de afectación, si lo tiene) o `sin_situacion` (un tramo sin situación registrada en RED: no se supone ninguna). Regla pura en `dominio/capa.ts`. Los bienes sin km no entran. Paginada por id del bien; un mismo km se consulta una vez por página.
- **Pantallas** (`src/web/`): la capa se dibuja como una tira por ramal en su lugar por km (del km sale todo; los tramos todavía no tienen geometría para un mapa por coordenadas), con leyenda, el estado en palabras y la misma información en una tabla, un renglón por tramo.

## Importación de los anexos 1 a 3 del PBCP (REQ-BIE-002)

- PBCP de cada línea, art. 3.1; PBCG 3.2.2.1 inc. 1: los bienes transferidos son las vías (anexo 1), los inmuebles aledaños (anexo 2) y los vehículos y máquinas viales (anexo 3; en San Martín también, aunque el art. 3.1 no los nombre: circular 2, consulta 34). `importarAnexo(deps, usuario, { linea, anexo, archivo, contenido })` carga un anexo de una línea; `POST /bienes/importaciones` lo expone.
- **Planilla**: la transcripción del PDF separada por punto y coma (la coma es el decimal del pliego), con la página y la fila del PDF en las dos primeras columnas y el encabezado del anexo en el primer renglón; las líneas vacías y las que empiezan con `#` son notas. Anexo 1: `pagina;fila;ramal;entre;km_desde;km_hasta;situacion`. Anexo 2 (el anexo no trae encabezado: los campos se deducen, hallazgos LB-28 y SM-27): `pagina;fila;nombre;ramal;provincia;estado;latitud;longitud;descripcion`. Anexo 3: `pagina;fila;rubro;patente;marca;modelo;anio;tipo;cantidad` (rubro «vehículos de calle» o «máquinas viales»). Sin el encabezado, 422 `planilla-invalida`.
- **Cada fila es un bien** transferido de la empresa de quien importa y de la línea del anexo, con su origen en la identidad del bien: línea, anexo, página, fila, archivo y texto original (columnas `origen_*` de `bienes.bienes`, que la base no deja cambiar). Anexo 1: una `via` por tramo, en su ramal y su km desde; anexo 2: un `inmueble` por sus coordenadas; anexo 3: un `vehiculo` (con patente) o una `maquina_vial` (por modelo, con la cantidad en la descripción: el anexo no trae número de serie), por línea.
- **Coordenadas**: los grados, minutos y segundos del anexo 2 se convierten a decimales (WGS84) para la versión del bien, y lo impreso queda en `latitud_impresa` y `longitud_impresa`. Sin hemisferio ni signo vale el del anexo (latitud sur, longitud oeste).
- **Sin ubicar** (contrato 5.2.7: nada se descarta): un inmueble sin coordenadas, con una ilegible o fuera de la Argentina, y una vía sin ramal o km legibles, con un ramal que no está en la red o es de otra línea, o con un km fuera de los tramos del anexo I según `ConsultasDeRed` a la fecha argentina de hoy, entran igual por línea: la versión lleva `sin_ubicar` (`sinUbicar: true` en la API y en los eventos; los bienes ubicados no llevan el campo) y el bien, `sin_ubicar_motivo`. Darle una ubicación con una edición quita la marca. Solo la importación crea bienes sin ubicar.
- **Duplicados**: la misma patente (sin espacios, guiones ni mayúsculas) o el mismo nombre (sin tildes ni mayúsculas) y coordenadas (a cinco decimales) que otro bien de la empresa, del mismo archivo o de una importación anterior, de cualquier línea o anexo. La fila entra igual, con `duplicado_de` apuntando al primero.
- **Consulta 111** (circular 5, solo Belgrano): rige lo que lista el anexo III, y el Concedente no confirma el guinche de Güemes, las zorras, los vagones vivienda o para trasladar maquinaria ni las casillas del personal. Lo que el anexo 3 lista se transfiere, así que ninguna fila del anexo se excluye por nombrar uno de esos equipos (contrato 5.2.7: nada se descarta): en Belgrano se carga como transferido y queda observada (`consulta-111`) para conciliarla contra el anexo III con el inventario recibido; en San Martín y Urquiza no se observa. Lo que no figura en el anexo no está en la planilla, así que la importación no lo da de alta.
- **Totales**: las filas de totales del anexo 1 no son bienes; quedan excluidas en el informe.
- **Idempotencia**: una fila es un solo bien por empresa, línea, anexo, página y fila (índice único). Volver a importar el mismo archivo no carga nada nuevo y da las mismas observaciones; una fila ya cargada que llega con otro texto no pisa el bien: queda rechazada en el informe (un cambio se hace editando el bien). Un candado por empresa, línea y anexo ordena dos importaciones en paralelo.
- **Informe**: el resumen (`leidas`, `cargadas`, `yaCargadas`, `sinUbicar`, `duplicadas`, `excluidas`, `rechazadas`), el bien de cada fila y las entradas rechazadas (fila desalineada, sin página o fila, repetida, rubro inválido, ya cargada con otros datos), excluidas (total) u observadas (celda vacía, sin ubicar, duplicado, consulta 111), con la línea del archivo, la página, la fila, el texto original, el motivo y el detalle. Queda en la auditoría de la importación (`bienes.importacion/<id>`).
- **Autorización**: `exigir(usuario, "escribir", { tipo, empresa, linea })` sobre la línea, sin ramal: una línea fuera del alcance da 404, y quien está restringido a algunos ramales no importa un anexo entero. La línea tiene que estar en la red (`linea-inexistente`).

## Relevamiento para el informe conjunto (REQ-BIE-003)

- Contrato 6.1.1, 6.1.4 a 6.1.6; 5.2.1 inc. 1; PBCG 3.2.2.2: durante la transición, el concesionario, la CNRT y BCyL relevan juntos la existencia y el estado de los bienes transferidos, con los contratos y gravámenes que pesan sobre ellos. El cierre del informe con efecto ante el Concedente es T1-76 (y es lo que pasa REQ-BIE-003 a hecho).
- **Un relevamiento por bien transferido** (`registrarRelevamiento`, `POST /bienes/relevamientos`): existencia (`verificada`, `faltante` o `no_relevada`), estado físico y jurídico, contratos y gravámenes (`{ tipo: contrato | gravamen, descripcion, referencia }`), fecha (no futura) y responsable. Verificado: exige los dos estados; verificado o faltante: la fecha y el responsable. Todo junto en un 422 `relevamiento-invalido`; un bien de otra clase, 422 `bien-no-transferido`; un segundo relevamiento del mismo bien, 409.
- **Edición** con `version` (409 si cambió): actualiza la fila y audita antes y después; la empresa y el bien no cambian (la base lo rechaza).
- **Listado del informe**: `GET /bienes/relevamientos` devuelve cada bien transferido vigente que el usuario puede ver con su relevamiento, o `existencia: no_relevada` y `relevamiento: null` si no lo tiene; filtra por `linea`, `ramal` y `existencia`.
- **Reloj**: vence al final del día 120 desde la firma del contrato (días corridos, hora argentina, `crearReloj` de `@crm/plazos`) y avisa desde 30 días antes. La tarea `bienes.reloj-del-informe-conjunto` de `crearTareasDeBienes({ firmaDelContrato })` (`src/worker.ts`) corre cada hora y deja, para cada empresa y línea con bienes transferidos, un aviso `por_vencer` y uno `vencido`, cada uno una sola vez (`bienes.avisos_informe_conjunto`), con cuántos siguen sin relevar; los audita y publica `bienes.informe-conjunto-avisado`. Hasta que T1-76 cierre el informe, nunca está cumplido. Falta que `apps/worker` la registre con la fecha de su configuración.

## Ocupación de los inmuebles (REQ-BIE-004)

- Contrato 6.1.2; PBCP anexo 2 de cada línea: el informe inicial incluye el estado de ocupación de los inmuebles con la zona, el carácter y la identidad de los ocupantes, si se conoce.
- **Ocupación** (`registrarOcupacion`, `POST /bienes/ocupaciones`), solo sobre un bien de tipo `inmueble` (si no, 422 `bien-no-inmueble`): zona como polígono WGS84 (al menos tres vértices en la Argentina; se guarda como GeoJSON) o como tramo de un ramal de la línea del inmueble entre dos km (`ramal-fuera-de-la-linea` si no), o los dos; carácter (`usurpacion`, `intrusion`, `ocupacion_con_titulo`, `uso_operador_pasajeros`, `instalacion_municipal` u `otra`, que exige el detalle); desde y la fecha en que se liberó. Sin zona o sin carácter, 422 `ocupacion-invalida` y no se guarda.
- **Línea y ramal propios**: la línea del inmueble y el ramal del tramo de la zona o, si la zona es solo un polígono, el del inmueble. Se autoriza a través del inmueble y, además, por esa ubicación; mover la zona a otro ramal exige también escribir en el nuevo.
- **Estado del inmueble** (`GET /bienes/inventario/:id/ocupacion`): `ocupado` si tiene alguna ocupación sin liberar; `libre` si no y su existencia está verificada o se liberaron todas; si no, `sin_relevar`.
- **Identidad del ocupante (reservada, Ley 25.326)**: llega como `ocupante` en el alta o la edición (`null` la borra) y se guarda en `bienes.ocupantes`, tabla con el comentario `reservado` (la exportación la excluye, T1-56). Ninguna ruta de T1-44 la devuelve a ningún rol, tampoco al concesionario: las consultas y los listados no leen esa tabla y los esquemas de salida no tienen el campo. La auditoría guarda solo el id del registro (`bienes.ocupante/<ocupacionId>` con `{ ocupacionId }`), nunca el valor ni una huella suya; los eventos no la llevan (`cambios` dice `ocupante` cuando cambió). Solo la leen los casos de uso de T1-88, que siguen.
- **Lectura auditada de la identidad del ocupante (T1-88; Ley 25.326)**: `leerOcupante` (`POST /bienes/ocupaciones/:id/ocupante/lecturas` con `{ motivo }`) e `identidadesDeOcupantes(deps, usuario, { linea, motivo })` para el informe inicial (T1-76). Exigen el rol `datos_reservados` por nombre (T1-86) además de un rol que lea (403; la ruta lo exige también en `config.permiso`, y el plugin de identidad audita su uso), autorizan la ocupación a través de su bien y por su propia línea y ramal (404 si es de otro alcance; el listado del informe filtra en SQL sobre la ocupación y su bien) y piden un motivo (422 `motivo-obligatorio`, hasta 500 caracteres). Cada ocupación leída deja en la misma transacción un registro de auditoría `leer` sobre `bienes.ocupante/<ocupacionId>` con `{ ocupacionId, motivo }` y el usuario como actor, nunca con el valor leído. La respuesta es `{ ocupacionId, bienId, identidad }` (`null` si no se cargó) con `cache-control: no-store`.

## Autorización

- El alta toma la empresa del usuario autenticado (un `empresaId` en el cuerpo se descarta) y exige `exigir(usuario, "escribir", { tipo, empresa, linea, ramal? })`: una línea o un ramal fuera de su alcance dan 404. Un bien por línea no tiene ramal: quien está restringido a algunos ramales no lo da de alta ni lo ve (misma semántica que `exigir`).
- Leer o editar por id carga el bien y llama `exigir` antes de tocarlo (404 si es de otra empresa, línea o ramal). La lectura a una fecha también exige la ubicación de esa versión.
- En una edición la empresa no cambia nunca (la base lo rechaza; un `empresaId` en el cuerpo se descarta); si cambian la línea o el ramal, también se exige escribir en la ubicación nueva. Con una `version` vieja, 409.
- Los listados filtran en SQL con `filtroDeAlcance` (`condicionDeAlcance` de `@crm/db`) sobre la empresa, la línea y el ramal de cada versión.
- Un relevamiento o una ocupación se autorizan a través de su bien (empresa, línea y ramal actuales): leer o editar por id carga el registro y su bien y llama `exigir` antes de tocarlo (404 si es de otro alcance); una ocupación, además, por su propia línea y ramal. El alta toma la empresa del usuario, que tiene que ser la del bien (si no, 404 como fuera del alcance). El listado de relevamientos filtra el alcance sobre la versión vigente del bien; el de ocupaciones, sobre la ocupación y sobre su bien.

## Rutas

| Ruta | Permiso | Qué hace |
| --- | --- | --- |
| `GET /bienes/inventario` | leer `bienes.bien` | Inventario vigente o a una `fecha`, filtrado por el alcance en SQL y por `linea`, `ramal`, `clase` y `tipo`, en orden de id, paginado con cursor (`despuesDe`, `limite` hasta 200) |
| `POST /bienes/inventario` | escribir `bienes.bien` | Alta (201 con `location`); 404 fuera del alcance, 422 si no cumple o está fuera del anexo I |
| `GET /bienes/inventario/:id` | leer `bienes.bien` | La versión vigente o, con `fecha`, la que regía; 404 si no existe, es de otro alcance o no existía |
| `GET /bienes/inventario/:id/versiones` | leer `bienes.bien` | Todas las versiones, de la primera a la vigente, con autor y fecha |
| `PATCH /bienes/inventario/:id` | escribir `bienes.bien` | Cambio con `version`: crea la versión siguiente; 404, 409 o 422 |
| `GET /bienes/capa` | leer `bienes.bien` | Capa geográfica: cada bien por ramal y km con su tramo y el estado del tramo según RED (REQ-BIE-008), a hoy o a una `fecha`, filtrada por el alcance en SQL y por `linea` y `ramal`, paginada por id |
| `POST /bienes/importaciones` | escribir `bienes.bien` | Importa un anexo 1, 2 o 3 del PBCP de una línea (201 con el informe); 404 si la línea está fuera del alcance, 422 si la entrada o el archivo no sirven o la línea no está en la red |
| `GET /bienes/relevamientos` | leer `bienes.relevamiento` | Bienes transferidos vigentes con su relevamiento o `no_relevada`, filtrado por el alcance en SQL y por `linea`, `ramal` y `existencia`, paginado por id del bien |
| `POST /bienes/relevamientos` | escribir `bienes.relevamiento` | Alta del relevamiento de un bien transferido (201 con `location`); 404, 409 o 422 |
| `GET /bienes/relevamientos/:id` | leer `bienes.relevamiento` | Un relevamiento; 404 si no existe o su bien es de otro alcance |
| `PATCH /bienes/relevamientos/:id` | escribir `bienes.relevamiento` | Cambio con `version`; 404, 409 o 422 |
| `GET /bienes/ocupaciones` | leer `bienes.ocupacion` | Ocupaciones filtradas por el alcance en SQL y por `bienId`, `linea`, `ramal`, `caracter` y `vigentes`, paginadas por id; sin la identidad del ocupante |
| `POST /bienes/ocupaciones` | escribir `bienes.ocupacion` | Alta de una ocupación de un inmueble (201 con `location`, sin la identidad); 404 o 422 |
| `GET /bienes/ocupaciones/:id` | leer `bienes.ocupacion` | Una ocupación, sin la identidad del ocupante; 404 si es de otro alcance |
| `PATCH /bienes/ocupaciones/:id` | escribir `bienes.ocupacion` | Cambio con `version`; un ramal nuevo tiene que estar en el alcance; 404, 409 o 422 |
| `POST /bienes/ocupaciones/:id/ocupante/lecturas` | rol `datos_reservados`, leer `bienes.ocupante` | Lectura auditada de la identidad del ocupante con `{ motivo }` (T1-88); 403 sin el rol, 404 fuera de alcance, 422 sin motivo |
| `GET /bienes/inventario/:id/ocupacion` | leer `bienes.ocupacion` | Estado de ocupación del inmueble (`libre`, `ocupado` o `sin_relevar`) y sus ocupaciones visibles; 422 si no es un inmueble |

## Datos

- `bienes.bienes`: la identidad de cada bien con `empresa_id`, `linea` y `ramal` actuales y el número de la versión vigente, con índice por los tres (contrato 7.2.10.2).
- `bienes.versiones_bien`: una fila por versión con todos los datos, `empresa_id`, `linea` y `ramal` (índice por los tres), el autor y la vigencia. Una sola vigente por bien; la empresa es la de su bien (clave foránea compuesta).
- La base rechaza `DELETE` y `TRUNCATE` en las dos (`bienes.rechazar_borrado()`, migración `0001-inalterabilidad.sql`), el cambio de empresa de un bien y todo `UPDATE` de una versión salvo cerrarla una vez; exige la ubicación según el tipo.
- `bienes.bienes` guarda también el origen de un bien en los anexos del PBCP (`origen_linea`, `origen_anexo`, `origen_pagina`, `origen_fila`, `origen_archivo`, `origen_texto`), las coordenadas impresas, la clave de duplicado, `duplicado_de` y `sin_ubicar_motivo` (migración `0003-importacion-de-anexos.sql`): todo o nada del origen, únicos por empresa, línea, anexo, página y fila, y sin cambios después del alta (`bienes.origen_inmutable()`). `versiones_bien.sin_ubicar` deja una versión por línea, salvo en un vehículo o una máquina vial.
- `bienes.relevamientos` (migración `0004-relevamiento-y-ocupacion.sql`): uno por bien (`unique (bien_id)`), con `empresa_id` y clave foránea compuesta al bien; la base exige fecha y responsable si está relevado y los estados si está verificado.
- `bienes.ocupaciones`: `empresa_id`, `linea` y `ramal` con índice (contrato 7.2.10.2), zona (`zona_poligono` GeoJSON, o `zona_ramal` con `zona_km_desde` y `zona_km_hasta`, y entonces `ramal = zona_ramal`), carácter y fechas; la base no la guarda sin zona ni carácter.
- `bienes.ocupantes`: la identidad del ocupante, una fila por ocupación, con el comentario `reservado`.
- `bienes.avisos_informe_conjunto`: un aviso por empresa, línea y estado (restricción `un_aviso_por_estado`); no cambia.
- En las cuatro, la base rechaza `DELETE` y `TRUNCATE` y el cambio de empresa o de bien.
- `crm_app` tiene `select`, `insert` y `update`; nunca `delete` (en los avisos, solo `select` e `insert`).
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
| `sinUbicar` | `true` (opcional) | Solo en un bien de los anexos del PBCP que no se pudo ubicar (REQ-BIE-002); los demás no llevan el campo |
| `autor` | string | `usuario:<id>` de quien lo cargó |
| `vigenteDesde` | string | Instante desde el que rige la versión |

Reservados: ninguno.

### `bienes.bien-modificado` · versión 1

Lo publica cada cambio de un bien: una versión nueva (REQ-BIE-001). Datos: los mismos de `bienes.bien-registrado` con los valores de la versión nueva (`version` es su número y `autor` quien la creó), más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `cambios` | string[] | Los campos que cambiaron respecto de la versión anterior |

Reservados: ninguno.

### `bienes.anexo-importado` · versión 1

Lo publica cada importación de un anexo del PBCP (REQ-BIE-002), después de los `bienes.bien-registrado` de sus bienes nuevos. Lo leen REG (informe de la carga inicial) y WEB. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `importacionId` | string | Id de la importación (`bim_…`) |
| `empresaId` | string | Empresa de quien importó: la de todos sus bienes |
| `linea` | string | Línea del PBCP |
| `anexo` | `1` \| `2` \| `3` | Anexo del PBCP |
| `archivo` | string | De qué archivo sale la transcripción |
| `huella` | string | SHA-256 del contenido |
| `filas` | `{ leidas, cargadas, yaCargadas, sinUbicar, duplicadas, excluidas, rechazadas }` | El resumen del informe (números) |
| `bienesNuevos` | string[] | Los bienes que dio de alta esta importación |
| `autor` | string | `usuario:<id>` de quien importó |

Reservados: ninguno.

### `bienes.relevamiento-registrado` · versión 1

Lo publica el alta del relevamiento de un bien transferido (REQ-BIE-003). Lo leen REG (informe conjunto, T1-76) y WEB. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `relevamientoId` | string | Id del relevamiento (`rlv_…`) |
| `bienId` | string | El bien transferido |
| `empresaId` | string | Empresa dueña del registro (la del bien) |
| `version` | number | 1 en el alta, uno más en cada cambio |
| `existencia` | `verificada` \| `faltante` \| `no_relevada` | Contrato 6.1.1 |
| `estadoFisico` | string \| null | Estado físico |
| `estadoJuridico` | string \| null | Estado jurídico |
| `contratosYGravamenes` | `{ tipo: contrato \| gravamen, descripcion, referencia }[]` | Contrato 6.1.6 |
| `fecha` | string \| null | AAAA-MM-DD del relevamiento |
| `responsable` | string \| null | Quién relevó |
| `autor` | string | `usuario:<id>` de quien lo cargó |

Reservados: ninguno.

### `bienes.relevamiento-modificado` · versión 1

Lo publica cada cambio de un relevamiento (REQ-BIE-003). Datos: los mismos de `bienes.relevamiento-registrado` con los valores nuevos, más `cambios` (string[]: los campos que cambiaron).

Reservados: ninguno.

### `bienes.ocupacion-registrada` · versión 1

Lo publica el alta de una ocupación de un inmueble (REQ-BIE-004). Lo leen REG y WEB (capa geográfica). Nunca lleva la identidad del ocupante. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `ocupacionId` | string | Id de la ocupación (`ocu_…`) |
| `bienId` | string | El inmueble |
| `empresaId` | string | Empresa dueña del registro (la del inmueble) |
| `linea` | string | Línea del inmueble |
| `ramal` | string \| null | Ramal del tramo de la zona o, si es un polígono, el del inmueble |
| `version` | number | 1 en el alta, uno más en cada cambio |
| `zona` | `{ poligono: { lat, lon }[] \| null, tramo: { ramal, kmDesde, kmHasta } \| null }` | Contrato 6.1.2 (i) |
| `caracter` | string | Contrato 6.1.2 (ii): `usurpacion`, `intrusion`, `ocupacion_con_titulo`, `uso_operador_pasajeros`, `instalacion_municipal` u `otra` |
| `detalle` | string \| null | Obligatorio con `otra` |
| `desde` | string \| null | AAAA-MM-DD desde cuándo se conoce |
| `liberadaEl` | string \| null | AAAA-MM-DD en que se liberó la zona |
| `autor` | string | `usuario:<id>` de quien la cargó |

Reservados: ninguno.

### `bienes.ocupacion-modificada` · versión 1

Lo publica cada cambio de una ocupación (REQ-BIE-004). Datos: los mismos de `bienes.ocupacion-registrada` con los valores nuevos, más `cambios` (string[]: los campos que cambiaron; `ocupante` si cambió la identidad, sin su valor).

Reservados: ninguno.

### `bienes.informe-conjunto-avisado` · versión 1

Lo publica la tarea del reloj del informe conjunto (REQ-BIE-003), una vez por empresa, línea y estado. Lo lee NOT (avisos). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `empresaId` | string | Empresa con bienes transferidos en la línea |
| `linea` | string | Línea |
| `estado` | `por_vencer` \| `vencido` | Desde 30 días antes del vencimiento, o vencido |
| `vence` | string | Fin del día 120 desde la firma del contrato (hora argentina) |
| `sinRelevar` | number | Bienes transferidos vigentes de la línea sin relevar |

Reservados: ninguno.
