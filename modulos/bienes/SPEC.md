# Módulo de bienes e inmuebles

Paquete `@crm/bienes`, esquema `bienes`. Lleva el inventario de los bienes concesionados durante los 50 años de la concesión: el maestro de bienes con sus cinco clases y sus versiones, el alcance territorial del anexo I y la carga inicial de los anexos 1 a 3 del PBCP (esta etapa); después, el informe conjunto de la transición, los movimientos, la ocupación y la vigilancia de los inmuebles, las explotaciones complementarias y el inventario final de la reversión. Requisitos: [plan/requisitos/BIE.md](../../plan/requisitos/BIE.md). Fuentes: contrato 1.1.1.20, 1.1.1.21, 1.1.1.73, 1.1.1.78, 5.2.7 y 6.2.1; PBCG 3.2.2.1; PBCP de cada línea, art. 3.1 y anexos 1 a 3; circular 2, consulta 34; circular 5, consultas 62 y 111.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests, cada una con su artículo: clases, tipos y su forma de ubicación, validación del alta, alcance del anexo I y corte de un día (`bienes.ts`); lectura de los anexos 1 a 3, coordenadas en grados, minutos y segundos, claves de duplicado y consulta 111 (`anexos.ts`); relevamiento del informe conjunto y su reloj de 120 días (`relevamiento.ts`); zona, carácter y estado de ocupación de los inmuebles (`ocupacion.ts`); observaciones, fotos, la única oportunidad y el cierre sin bienes no relevados (`observacion.ts`); el cierre manual de las fotos perdidas (`cierreDeFotos.ts`); acta de TdP con su fecha y su referencia, escala del estado, deterioro respecto del inicio y calificación de un reclamo de la AC por el 9.6.7 (`lineaDeBase.ts`); el pedido de congelar el inventario inicial y quién lo responde (`pedidoDeCongelamiento.ts`); constancia de quién firmó según el acta y comunicación fehaciente de la huella (`actaDelInventario.ts`); JSON canónico y huella SHA-256 (`huella.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica el evento (`bienes.ts`; la importación de los anexos, `anexos.ts`; el relevamiento, `relevamientos.ts`; la ocupación, `ocupaciones.ts`; los avisos del reloj del informe conjunto, `informeConjunto.ts`; las observaciones, `observaciones.ts`; el cierre manual de las fotos perdidas, `cierreDeFotos.ts`, y el de un PDF del acta pendiente, `cierreDePdf.ts`, con lo que comparten en `cierreManual.ts`; el cierre del informe conjunto, `informesConjuntos.ts`; el inventario inicial y la línea de base de un bien, `inventarioInicial.ts`; el pedido de congelarlo, que confirma otra persona, `pedidosDeCongelamiento.ts` y `pedidoDeCongelamientoGuardado.ts`; el acta firmada, la comunicación de la huella y lo que la verificación compara fuera de la fila, `actaDelInventario.ts`; los reclamos de la AC, `reclamos.ts`) |
| `fixtures/anexos/` | Extractos de los anexos 1 a 3 del PBCP Belgrano transcriptos a planilla, para los tests (hay que cotejarlos con el PDF antes de usarlos como dato) |
| `src/http/` | `crearPluginDeBienes(dependencias)`: el plugin de Fastify que monta `apps/api`, con sus esquemas (`esquemas.ts`, `esquemasDeRelevamiento.ts`, `esquemasDelInforme.ts` y `esquemasDeLineaDeBase.ts`) |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/web/` | `paginas` que monta `apps/web` bajo `/modulos/bienes`: el inventario a una fecha (`/`), el relevamiento (`/relevamiento`) y la capa geográfica (`/capa`), con su lógica pura en `modelo.ts` y sus consultas en `api.ts` |
| `src/worker.ts` | `suscriptores` y `tareas` que registra `apps/worker` (vacías) y `crearTareasDeBienes({ firmaDelContrato })`, con el reloj del informe conjunto; `crearTareaDeConciliarFotos` y `crearTareaDeConciliarPdfsDelActa` (T1-217), con el almacén |
| `src/contratos.ts` | Lo único que puede importar otro módulo: eventos, tipos públicos, las clases y los tipos de bien, y la interfaz `LeerActaDelInventarioInicial` |
| `src/consultas.ts` | `leerActaDelInventarioInicial`, la implementación de esa interfaz (`@crm/bienes/consultas`, solo para las apps; ADR 0009 §2) |

## Montaje

`crearPluginDeBienes({ db, consultasDeRed })` recibe de la app el Kysely de la base única y el puerto `ConsultasDeRed` de `@crm/red-ferroviaria/contratos`, que la app arma con `crearConsultasDeRed()` en su punto de composición (ADR 0009 §2). Opcionalmente, `reloj` (los tests lo fijan). `actaDeLaRed` da el acta confirmada de la red, para no congelar el inventario inicial con otra (T1-432): el plugin arranca sin ella, pero no congela (503, T1-458). Las migraciones se descubren solas (`./migraciones`), después de las de `@crm/red`.

## Maestro de bienes (REQ-BIE-001)

- **Clases** (contrato 1.1.1.20): `transferido` (bienes transferidos, 1.1.1.21), `instrumental` (instrumental de medición y control, técnico 18), `material` (materiales e insumos para obras, técnico 21), `incorporado` (en adición o reemplazo) y `resultante_de_obra`.
- **Tipos y ubicación**: el tipo dice cómo se ubica el bien. `vehiculo` y `maquina_vial` van por línea, sin ramal ni km (anexo 3 del PBCP); `inmueble`, por ramal y km, por coordenadas WGS84 o por los dos (anexo 2); `via`, `obra_de_arte`, `estacion`, `instalacion`, `instrumental`, `material` y `otro`, por ramal y km (la fuente de verdad de la red; las coordenadas se derivan). Interpretación (validar con el asesor): el pliego no trae un catálogo de tipos; este cubre los anexos y crece con una migración. Las coordenadas tienen que caer en la Argentina continental (latitud −56 a −21, longitud −74 a −53), para atajar latitud y longitud invertidas.
- **Alta**: rechaza un bien sin clase, línea, tipo, descripción o la ubicación de su tipo, con todas las faltas juntas en un 422 `bien-invalido`. La línea tiene que existir en la red (`linea-inexistente`) y el ramal ser de esa línea (`ramal-fuera-de-la-linea`), según `plataforma/red`.
- **Versiones**: cada cambio cierra la versión vigente (`vigenteHasta`) y agrega la siguiente con su autor y su fecha; la anterior queda como estaba. Una versión rige en `[vigenteDesde, vigenteHasta)`. La fecha es la del reloj de la app; si el reloj fuera para atrás, la versión nueva empieza cuando cierra la anterior (el historial no retrocede).
- **Inventario a una fecha**: con `fecha` (AAAA-MM-DD), el inventario tal como estaba al terminar ese día en la Argentina (UTC−3, corte exclusive a la medianoche siguiente): de cada bien, la versión que regía. Un bien que todavía no existía no aparece (404 por id).
- **Estado** (REQ-BIE-007; T1-77): `bueno`, `regular`, `malo` o `fuera_de_servicio`, de mejor a peor (la escala de REQ-BIE-022; interpretación, validar con el asesor: los anexos del PBCP califican la conservación de muy bueno a malo y el técnico 27.9.1 las obras de arte de bueno a malo). Opcional en el alta y en la edición (`null` lo quita); cambiarlo es una versión nueva, así el estado a una fecha es el de la versión que regía. Como `sinUbicar`, la clave solo está cuando hay estado.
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
- **Informe**: el resumen (`leidas`, `cargadas`, `yaCargadas`, `sinUbicar`, `duplicadas`, `excluidas`, `rechazadas`), el bien de cada fila y las entradas rechazadas (fila desalineada, sin página o fila, repetida, rubro inválido, ya cargada con otros datos), excluidas (total) u observadas (celda vacía, sin ubicar, duplicado, consulta 111), con la línea del archivo, la página, la fila, el texto original, el motivo y el detalle. Queda en la auditoría de la importación (`bienes.importacion/<id>`), sin el nombre del archivo (T1-499).
- **Autorización**: `exigir(usuario, "escribir", { tipo, empresa, linea })` sobre la línea, sin ramal: una línea fuera del alcance da 404, y quien está restringido a algunos ramales no importa un anexo entero. La línea tiene que estar en la red (`linea-inexistente`).

## Relevamiento para el informe conjunto (REQ-BIE-003)

- Contrato 6.1.1, 6.1.4 a 6.1.6; 5.2.1 inc. 1; PBCG 3.2.2.2: durante la transición, el concesionario, la CNRT y BCyL relevan juntos la existencia y el estado de los bienes transferidos, con los contratos y gravámenes que pesan sobre ellos. El cierre del informe con efecto ante el Concedente es T1-76 (y es lo que pasa REQ-BIE-003 a hecho).
- **Un relevamiento por bien transferido** (`registrarRelevamiento`, `POST /bienes/relevamientos`): existencia (`verificada`, `faltante` o `no_relevada`), estado físico y jurídico, contratos y gravámenes (`{ tipo: contrato | gravamen, descripcion, referencia }`), fecha (no futura) y responsable. Verificado: exige los dos estados; verificado o faltante: la fecha y el responsable. Todo junto en un 422 `relevamiento-invalido`; un bien de otra clase, 422 `bien-no-transferido`; un segundo relevamiento del mismo bien, 409.
- **Edición** con `version` (409 si cambió): actualiza la fila y audita antes y después (los textos que pueden nombrar a una persona, reservados: T1-499, abajo); la empresa y el bien no cambian (la base lo rechaza).
- **Listado del informe**: `GET /bienes/relevamientos` devuelve cada bien transferido vigente que el usuario puede ver con su relevamiento, o `existencia: no_relevada` y `relevamiento: null` si no lo tiene; filtra por `linea`, `ramal` y `existencia`.
- **Reloj**: vence al final del día 120 desde la firma del contrato (días corridos, hora argentina, `crearReloj` de `@crm/plazos`) y avisa desde 30 días antes. La tarea `bienes.reloj-del-informe-conjunto` de `crearTareasDeBienes({ firmaDelContrato })` (`src/worker.ts`) corre cada hora y deja, para cada empresa y línea con bienes transferidos, un aviso `por_vencer` y uno `vencido`, cada uno una sola vez (`bienes.avisos_informe_conjunto`), con cuántos siguen sin relevar; los audita y publica `bienes.informe-conjunto-avisado`. El cierre del informe de la línea (T1-76) lo cumple: una empresa y línea con el informe cerrado no recibe más avisos. Falta que `apps/worker` la registre con la fecha de su configuración.

## Ocupación de los inmuebles (REQ-BIE-004)

- Contrato 6.1.2; PBCP anexo 2 de cada línea: el informe inicial incluye el estado de ocupación de los inmuebles con la zona, el carácter y la identidad de los ocupantes, si se conoce.
- **Ocupación** (`registrarOcupacion`, `POST /bienes/ocupaciones`), solo sobre un bien de tipo `inmueble` (si no, 422 `bien-no-inmueble`): zona como polígono WGS84 (al menos tres vértices en la Argentina; se guarda como GeoJSON) o como tramo de un ramal de la línea del inmueble entre dos km (`ramal-fuera-de-la-linea` si no), o los dos; carácter (`usurpacion`, `intrusion`, `ocupacion_con_titulo`, `uso_operador_pasajeros`, `instalacion_municipal` u `otra`, que exige el detalle); desde y la fecha en que se liberó. Sin zona o sin carácter, 422 `ocupacion-invalida` y no se guarda.
- **Línea y ramal propios**: la línea del inmueble y el ramal del tramo de la zona o, si la zona es solo un polígono, el del inmueble. Se autoriza a través del inmueble y, además, por esa ubicación; mover la zona a otro ramal exige también escribir en el nuevo.
- **Estado del inmueble** (`GET /bienes/inventario/:id/ocupacion`): `ocupado` si tiene alguna ocupación sin liberar; `libre` si no y su existencia está verificada o se liberaron todas; si no, `sin_relevar`.
- **Identidad del ocupante (reservada, Ley 25.326)**: llega como `ocupante` en el alta o la edición (`null` la borra) y se guarda en `bienes.ocupantes`, tabla con el comentario `reservado` (la exportación la excluye, T1-56). Ninguna ruta de T1-44 la devuelve a ningún rol, tampoco al concesionario: las consultas y los listados no leen esa tabla y los esquemas de salida no tienen el campo. La auditoría guarda solo el id del registro (`bienes.ocupante/<ocupacionId>` con `{ ocupacionId }`), nunca el valor ni una huella suya; los eventos no la llevan (`cambios` dice `ocupante` cuando cambió). Solo la leen los casos de uso de T1-88, que siguen.
- **Lectura auditada de la identidad del ocupante (T1-88; Ley 25.326)**: `leerOcupante` (`POST /bienes/ocupaciones/:id/ocupante/lecturas` con `{ motivo }`) e `identidadesDeOcupantes(deps, usuario, { empresa, linea, informeId?, bienIds, ocupacionIds?, motivo })` para el informe inicial (T1-76), que filtra en SQL por la empresa y los bienes del informe (y, si vienen, sus ocupaciones; T1-133, Ley 25.326 art. 4): sin `informeId`, los bienes pedidos que hoy están en la línea del informe (el cierre); con `informeId`, los que ese informe cerrado llevó (`bienes_de_informe_conjunto`). Exigen el rol `datos_reservados` por nombre (T1-86) además de un rol que lea (403; la ruta lo exige también en `config.permiso`, y el plugin de identidad audita su uso). `leerOcupante` autoriza la ocupación a través de su bien y por su propia línea y ramal (404 si es de otro alcance); `identidadesDeOcupantes` autoriza por el informe (alcance de lectura sobre su empresa y su línea; sin él devuelve `[]` sin leer ni auditar) y no por la línea ni el ramal de la ocupación, que no siguen al bien: el ocupante de un bien que cambió de línea antes del cierre entra al informe de la línea nueva (T1-199). Los dos piden un motivo (422 `motivo-obligatorio`, hasta 500 caracteres). Cada ocupación leída deja en la misma transacción un registro de auditoría `leer` sobre `bienes.ocupante/<ocupacionId>` con `{ ocupacionId, motivo: "[reservado]", textosGuardados }` y el usuario como actor, nunca con el valor leído; el motivo está en `bienes.textos_de_la_auditoria` (T1-499, abajo). La respuesta es `{ ocupacionId, bienId, identidad }` (`null` si no se cargó) con `cache-control: no-store`.

## Observaciones y discrepancias (REQ-BIE-005)

- Contrato 6.1.3: durante la confección del informe inicial el concesionario puede observar el estado de los bienes y pedir la desafectación de los que no sirvan; 6.1.5: las discrepancias no impiden firmar, pero se asientan expresamente en el informe y en el inventario; 6.3.5: pasada esa oportunidad, no puede pedir la desafectación por disconformidad con el estado. Circular 5, consulta 63; PBCG 4.2.1.8 y 4.2.1.9; contrato 5.2.7 (BCyL entrega la información sin garantía de exactitud).
- **Observación** (`registrarObservacion`, `POST /bienes/observaciones`), solo sobre un bien transferido (si no, 422 `bien-no-transferido`): el texto, el dato del anexo del PBCP que contradice (`datoDelAnexo: { campo, valor }`), si pide la desafectación (`pideDesafectacion`) y fotos. Sin texto o sin el dato del anexo, 422 `observacion-invalida` con todas las faltas.
- **Fotos** (T1-135): cada una llega con su archivo (`contenido` en base64 y `tipo`: solo `image/jpeg` o `image/png`, con la firma del formato y hasta el tamaño máximo; si no, 422 `observacion-invalida` con `fotos/<i>/contenido` o `fotos/<i>/tipo`), el nombre, el autor y la hora de captura (ISO 8601 con zona horaria, no futura). La huella SHA-256 la calcula el servidor con el contenido; la del cliente es opcional y, si viene y no coincide, 422 `huella-no-coincide` sin registrar ni subir nada. Hasta 10 fotos por pedido y 50 por observación (contando las pendientes), sin repetir una foto (por la huella del servidor). `POST /bienes/observaciones/:id/fotos` suma fotos; la observación en sí no se edita ni se borra (es la constancia de lo observado).
- **Carga al almacén** (T1-135; ADR 0002): el almacén es COMPLIANCE y lo que se sube no se borra, así que primero la base y después el almacén. (1) Una transacción autoriza (permiso, empresa del bien, informe abierto, topes) y registra la intención de carga de cada foto (`pendiente`, con la clave `bienes/<empresa>/observaciones/<observación>/fotos/<foto>.<ext>`, el tipo, el tamaño y la huella), y la audita (`crear` en el alta, `registrar-carga-de-fotos` al sumar). (2) Se sube cada foto a su clave. (3) Otra transacción vuelve a autorizar, completa la versión que devolvió el almacén (`guardada`), audita (`guardar-fotos`) y publica `bienes.observacion-ampliada`. Si la subida falla (o el almacén devuelve otra huella), 502 `foto-no-subida` y la intención queda `pendiente` para conciliar; una foto pendiente no sale en las lecturas de la observación, pero cuenta para el tope y para no repetir. En el alta, la observación ya quedó registrada: el error la nombra (header `Location` y el detalle) para sumarle las fotos con `POST /bienes/observaciones/:id/fotos` en vez de repetir el alta. Una pendiente que la conciliación marca `fallida` (el archivo no llegó al almacén) ya no cuenta para el tope ni para no repetir: la misma foto se vuelve a cargar como una intención nueva. Sin almacén (`DependenciasDeBienes.almacen`), una carga con fotos responde 503 `almacen-no-configurado`; una observación sin fotos se sigue registrando. El cuerpo de las dos rutas se acota con `tamanoMaximoDeArchivo` (50 MiB por omisión): 4/3 por el base64 más 64 KiB.
- **Conciliación de las fotos pendientes** (T1-206, T1-285): la retención mínima que se exige a la versión encontrada es `retencionMinimaDesde(modificadoEn)` del almacén del worker, o sea su `ARCHIVOS_RETENCION_DIAS`. Esa variable tiene que ser igual en la API y en el worker, y no se sube con fotos `pendiente` en vuelo: con más días en el worker que los que usó la API al subir, una foto legítima queda `fallida` (final) con `sin-retencion-compliance`; el archivo sigue retenido en el bucket. Una foto que encuentra tomado el candado del informe de su línea (pedido sin esperar, con la fila de la foto ya tomada) no queda para la hora siguiente (T1-300): ocupado → se reintenta una vez (`REINTENTOS_DE_UNA_FOTO_OCUPADA`): el bien `FOR SHARE`, el candado esperado con `lock_timeout` (`ESPERA_DEL_CANDADO_DE_LA_LINEA_MS`, 3 s: el cierre del informe y las cargas de fotos de esa línea esperan detrás) y después la fila de la foto por id (`for update skip locked`), el orden canónico de `observacionParaFotos` y del reintento de `agregarFotos`. Si la consigue, asienta la versión que ya encontró (sin volver al almacén); si vence la espera o la otra corrida la cerró o la tiene, queda en `pendientes`, sin error. La E/S al almacén va siempre antes del candado de la línea: un almacén que no responde retiene solo la fila de la foto. Un error inesperado en una foto (no del almacén ni del dominio) la deja `pendiente` (su transacción se deshace entera, ADR 0003), va al log sin el contenido y la corrida sigue con las demás. Si es transitorio, se resuelve solo en la próxima corrida y va a `warn`: 55P03 (`lock_timeout`), 40001 (serialización), 40P01 (bloqueo mutuo), la clase 08 (conexión) y los cortes de red del driver `pg` (`ECONNRESET`, `ECONNREFUSED`, «Connection terminated»). Cualquier otro (42501 permiso, 42P01 tabla inexistente, clase 23 integridad, clase XX interna, un error de código) va a `error` con el id de la foto y el código (sin el mensaje), y al terminar la corrida se lanza `ConciliacionConErrores` (un `AggregateError` con esos errores y el resultado): la tarea programada lo propaga y pg-boss marca el trabajo fallido en vez de dejarlo en verde (revisión de la PR #402). El agregado no lleva los errores crudos (pg-boss lo guarda en `pgboss.job.output` y el `detail` de un error de `pg` trae los valores de la fila): por foto, un `Error` nuevo con el id de la foto, el código y el nombre, a lo sumo 20 (`TOPE_DE_ERRORES_EN_EL_AGREGADO`), con el total en `total`. Excepción explícita: un error del almacén (`consultar` o `leer`) al conciliar una foto deja la foto `pendiente` y la corrida termina sin error, porque afecta a todas las fotos y la corrida siguiente lo vuelve a probar; el de red, de timeout, un 5xx o un 429 va a `warn`, y el resto (credenciales, AccessDenied, bucket inexistente, objeto incompleto: `esErrorTransitorioDelAlmacen`) a `error`, con el id de la foto, la clave, el código, el estado HTTP y el id del pedido, sin el mensaje de S3 (T1-557; `errorDelAlmacen.ts`: vale para todo error del almacén que el módulo escribe o deja salir).
- **Comprobación del almacén antes de marcar fotos** (T1-393; `comprobacionDelAlmacen.ts` y `dominio/fallaSistemica.ts`): `fallida` es final, así que la corrida controla tres cosas antes de escribir. (1) La foto `guardada` con el último intento más reciente tiene que estar en el almacén del worker, con la versión registrada y en modo COMPLIANCE; no se le exige el plazo de `ARCHIVOS_RETENCION_DIAS` (T1-400), que sí se exige a la pendiente. Va en toda corrida, haya o no pendientes. Si no se cumple, o si el almacén da error, no se marca ninguna foto, el motivo va al log de `error` y la corrida lanza `AlmacenSinComprobar` (`archivo-ausente`, `otra-version`, `sin-retencion-compliance` o `error-del-almacen`): el trabajo queda `failed`. Sin ninguna `guardada` no hay con qué comprobar: no se marca `fallida` ninguna, siguen `pendiente` y va un `warn` con la cantidad de pendientes en condiciones de conciliarse (no se avisa si son cero). Una que está en el almacén y pasa todos los controles sí queda `guardada`, y la corrida siguiente ya comprueba con ella. (2) Se consultan todas las claves del lote sin escribir, sin filas ni candados tomados. Hay falla sistémica si más de la mitad de las que el almacén respondió están ausentes o sin retención COMPLIANCE, y son al menos `MINIMO_DE_SOSPECHOSAS_PARA_LA_FALLA_SISTEMICA` (11: una más que las fotos de un pedido, para que una carga entera perdida se pueda cerrar). El tope se aplica a cada línea de cada empresa (la del bien): en la que lo supera no se toca ninguna foto en esa corrida, tampoco las que están, y va un `error` al log que la nombra; las demás se concilian. Además, de cada línea se cierran a lo sumo `MAXIMO_DE_PERDIDAS_POR_LINEA` por corrida (10, las de un pedido): con más, aunque no sean la mayoría, ninguna de esas se marca `fallida`, va un `error` al log y las sanas de la línea sí se asientan; protege de un almacén equivocado solo en parte. Y el tope se aplica al lote entero: si lo supera, aunque ninguna línea supere el suyo, ninguna ausente o sin retención se marca `fallida` en ninguna línea, pero las sanas de las líneas que no superaron su tope sí quedan `guardada`. Si se superó algún tope, la corrida lanza `FallaSistemicaDelAlmacen` después de conciliar lo que se puede, con las cuentas por línea (`lineas`), el `resultado` y, en `errors` y `total`, los errores no transitorios de las demás fotos, resumidos como en `ConciliacionConErrores`. (3) Por cada pendiente del lote, la `guardada` más cercana anterior a su último intento (o del mismo instante) o, si no hay, la más cercana posterior pasa el mismo control que la más reciente (T1-400, `comprobarLosControles`): detecta que la API o el worker pasaron por error a otro bucket y ya se guardó algo ahí. Salen de una sola consulta SQL y cada una se busca una vez en el almacén. Si una falla (regla de la sesión de revisión de la PR #441), quedan **trabadas** solo sus pendientes: la que está en el almacén y pasa todos los controles se asienta, y a la otra no se le pone ninguna marca y sigue `pendiente`. Las demás se concilian, para que una evidencia perdida de una línea no deje a las sanas de otra esperando hasta que se cierre su informe (contrato 6.3.5). Al terminar, la corrida lanza `ControlesCercanosSinComprobar` (un `AlmacenSinComprobar` con los controles que fallaron y el `resultado`), también si todas las trabadas se asentaron. Las trabadas que faltan cuentan para los topes de (2); si se superó alguno, se lanza `FallaSistemicaDelAlmacen` y los controles fallidos quedan en el log. El log de `error` distingue los dos casos en `control`: `mas-reciente`, que frena todo, y `cercano`, que lleva los ids de sus `pendientes`; y lo que se encontró de una trabada que está pero no se puede asentar va con `trabada: true`. **Una `guardada` que ya no está en el almacén es una pérdida de evidencia por sí misma**: va al log de `error` con `evidenciaPerdida: true`, en su propio renglón si es la cercana. Límites: si el almacén cambió entre la guardada de control y la pendiente, no se detecta; y una trabada que no se puede asentar deja el trabajo `failed` cada hora mientras no haya otra `guardada` sana más cercana: si falta o no tiene la retención, la salida es el cierre manual (T1-423, abajo), que la deja `fallida`, y la corrida siguiente termina bien si no queda otra trabada. La que **está** en el almacén pero no se puede asentar sale por el mismo cierre manual si su control se perdió (T1-536, abajo). Después de mirar el lote, cada foto que no quedó frenada se concilia como siempre, volviendo a mirar el almacén con la fila bloqueada; una que falta ahí y no faltaba al mirar el lote queda `pendiente`. Consecuencias: con `ARCHIVOS_RETENCION_DIAS` subida, la conciliación sigue (T1-400), pero las pendientes que ya habían llegado al almacén no cumplen el plazo nuevo y quedan `fallida` (`sin-retencion-compliance`) si ningún tope lo frena: no se sube mientras haya fotos `pendiente`; si a la última foto guardada le falta el archivo, falla hasta que haya otra más nueva; y 11 o más fotos perdidas de verdad de una línea quedan `pendiente`, con el trabajo `failed` cada hora, hasta que se reenvían (el reintento reusa la intención) y quedan 10 o menos. Con el informe inicial de esa línea ya cerrado el reenvío se rechaza (`informe-inicial-cerrado`; contrato 6.3.5): hay que cerrarlas a mano (T1-398, abajo). Si además son la mayoría de su línea en el lote, esperan también las sanas de esa línea; las de las otras se asientan, pero si el lote entero supera el tope sus perdidas siguen `pendiente`. Las que quedan `pendiente` siguen ocupando lugar en el lote (`LOTE_DE_LA_CONCILIACION`, 500, de la más vieja a la más nueva).
- **Cierre manual de las fotos perdidas** (T1-398; `aplicacion/cierreDeFotos.ts`; `0017-cierre-manual-de-fotos.sql`): el pliego no lo prevé, la regla es del sistema (`plan/decisiones.md`, 2026-12-24). Un usuario del concesionario pide dar por perdidas de 1 a `MAXIMO_DE_FOTOS_POR_CIERRE` (20) fotos `pendiente` de una sola línea, elegidas una por una y con motivo escrito, y **otro** lo confirma o lo rechaza con el suyo. Pedir no cambia ninguna foto: se puede reenviar y la conciliación la puede asentar; confirmar las deja `fallida`, que no vuelve atrás.
  - **Se comprueba al pedir y de nuevo al confirmar**, antes de la transacción: primero el almacén, con las fotos de control (`comprobarParaElCierre`, los mismos controles de la conciliación: están, con su versión y en COMPLIANCE, sin exigirles el plazo configurado; T1-400), y después cada foto con `mirarLaFoto`. Se cierra la que no está o no cumple la retención COMPLIANCE y, si se perdió su control más cercano, también la que está y no se puede asentar (T1-536, abajo). Si alguna está bien, o está y su control más cercano está sano, 422 `foto-en-el-almacen`: esas siguen `pendiente` y la conciliación las asienta o las marca sola. Si el almacén no se pudo comprobar, no respondió o todavía no hay ninguna `guardada`, 503 `almacen-sin-comprobar`.
  - **Fotos de control** (`fotosDeControl`): la `guardada` más reciente, como la conciliación, y además, por cada foto pedida, la `guardada` más cercana anterior a su último intento (o del mismo instante) o, si no hay, la más cercana posterior. Detecta que la API pasó a otro bucket y ya guardó ahí: la más reciente está bien, pero la anterior a la pedida falta. Cada una se consulta una vez y salen de una sola consulta SQL. Con una que falle, 503 y no se cierra nada, salvo la salida del punto siguiente. Pueden ser de otra empresa: la respuesta es la misma sin ninguna `guardada` o con cualquier falla, sin el motivo ni la foto, que van al log; en la auditoría del pedido y de la confirmación quedan en `fotosDeControl`. **Si alguna lectura o exportación llega a mostrar el historial de auditoría de los cierres manuales, tiene que sacar `fotosDeControl` y `controlesSalteados`, o dejar solo las de la empresa y el alcance del usuario, y el actor de `registrar-foto-guardada-perdida`, que puede ser de otra empresa** (contrato 7.2.10.2). Límite: si el almacén cambió entre la foto de control y la pedida, no se detecta; pasa seguro si no hay ninguna `guardada` anterior y las posteriores ya están en el almacén equivocado.
  - **El control más cercano también se perdió** (T1-423; `0022-controles-perdidos-del-cierre-de-fotos.sql`): si la guardada más cercana a una pedida no está o no tiene la retención COMPLIANCE, se saltea y se usa la siguiente que esté bien de cada lado: hacen falta **una anterior y una posterior** al último intento de la pedida. Con una sola, 503. De cada lado se saltean hasta `MAXIMO_DE_CONTROLES_SALTEADOS` (10) seguidas. No se saltean la guardada más reciente (con el almacén equivocado es la que falta: hay que esperar a que se guarde otra), una por la que el almacén da error ni una con otra versión.
    - **El pedido lo dice** en `controlesSalteados`: el id de la foto, de su observación y de su bien, el hallazgo, cuándo se subió (`subidaEn`) y por cuáles de las pedidas, de la que se subió antes a la que se subió después. Si es de otra empresa o está fuera del alcance de lectura de quien mira, los tres ids van en `null`, pero `subidaEn` va siempre. Es el último intento de subirla (`intentada_en`), el mismo con el que se decide cuál es la más cercana: se compara con los cambios de configuración del almacén. En la auditoría del pedido y de la confirmación van todas, con su clave y su versión.
    - **Al confirmar** no se saltea ninguna que el pedido no diga: 409 `controles-distintos`, que nombra la foto pedida y no la de control. La otra que se perdió queda registrada igual, en su propia transacción y antes de responder el 409 (también si se responde `foto-con-otro-hallazgo`); quien no puede confirmar recibe su 403 o 404 antes y no registra nada. Con menos que al pedir, se confirma.
    - **La guardada que se perdió queda registrada** en `fotos_guardadas_perdidas`, en la misma transacción que el pedido (o en la suya, si apareció al confirmar), con la acción `registrar-foto-guardada-perdida` sobre su observación y el evento `bienes.foto-guardada-perdida`. Sigue `guardada`: no se marca sola. Una vez por foto y hallazgo: si una respuesta del almacén se repite no se registra de nuevo, y la consulta muestra el último hallazgo nuevo y desde cuándo se conoce. La consulta el concesionario de su empresa con `GET /bienes/fotos-guardadas-perdidas`, que no dice quién pidió o confirmó el cierre con el que se supo. Son solo las que se encontraron así: nadie revisa todas las guardadas, y si el almacén no se pudo comprobar (503) o una de las pedidas está en él (422) quedan solo en el log.
    - **Límite**: si la API usó otro almacén durante un tiempo y volvió, lo que subió entonces parece perdido y tiene una guardada sana de cada lado: se puede cerrar una foto que está en el otro. El sistema no lo distingue: quien confirma ve qué se salteó y cuándo se subió cada una, y con una sola ya tiene que buscar en ese otro almacén antes de confirmar. Que no se haya salteado ninguna no descarta otro almacén: para la primera foto de ese período el control anterior está sano. Por eso siempre se mira el registro de cambios de `ARCHIVOS_*` antes de confirmar. Por lo mismo, si al confirmar la API apunta a otro almacén, una foto sana puede quedar registrada como perdida: sigue `guardada` y no se cierra nada. La sesión de revisión aceptó este riesgo el 2026-12-28.
  - **La que está y no se puede asentar** (T1-536; `0024-cierre-de-fotos-que-no-se-pueden-asentar.sql`): los mismos motivos con los que la conciliación la da por `fallida`. `otra-huella`: el SHA-256 recalculado del contenido, o el del metadato, no es el registrado, o el archivo supera el tamaño máximo y no se lee (contrato 6.1.5); `archivo-sin-huella`: no lo subió la API; `otro-tipo`; `informe-inicial-cerrado`: el archivo está bien, pero el informe de su línea se cerró y no se asienta nada nuevo (contrato 6.3.5); y `bien-no-transferido` (6.1.1).
    - **Queda `fallida`**, como la deja la conciliación por esos mismos motivos: no hay un estado nuevo, y lo que muestran los informes, las observaciones y la exportación no cambia. Nunca queda `guardada`. El archivo no se toca: sigue en su clave, con su versión y su retención.
    - **El pedido dice qué hay** en `fotos[].encontrado`: la versión y la huella recalculada; `null` si no hay archivo. La huella va en `null` si no se leyó: el archivo supera el tamaño máximo, o le falta la retención y no hizo falta leerlo.
    - **Con qué se comprueba el almacén** (el criterio de T1-534): si en su clave está el contenido registrado, con el SHA-256 recalculado, alcanza con que la guardada más reciente esté bien; eso ya prueba que el almacén es el suyo. Si hay otra cosa, o nada, hacen falta una sana de cada lado. El tope de perdidas seguidas de cada lado vale igual.
    - Leer los archivos de un pedido tiene un plazo de 30 s en total (`PLAZO_DE_LA_LECTURA_AL_CERRAR_MS`): vencido, 503. También es 503 si la clave tiene más de 100 versiones.
  - **El mismo hallazgo**: si al confirmar el almacén responde por una foto otra cosa que al pedir (por ejemplo, un archivo ausente que apareció sin la retención exigida), u otra versión u otra huella (T1-536), 409 `foto-con-otro-hallazgo`, que nombra las que cambiaron, y no se cierra ninguna. Se rechaza el pedido y se pide de nuevo.
  - **Todo o nada**: con una sola foto que no se pueda cerrar no se cierra ninguna. 409 si ya no está pendiente (`foto-no-pendiente`), si su último intento de subida tiene una hora o menos (`foto-con-carga-en-curso`, `ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS`), si está en otro pedido abierto (`foto-con-pedido-abierto`) o si otra operación tiene la fila tomada (`foto-ocupada`). Un pedido que ya no se puede confirmar se suelta rechazándolo. Si mientras tanto otra persona respondió o retiró el pedido, la confirmación no informa un problema de la foto: antes de dar uno de esos tres primeros motivos vuelve a leer el pedido y, si ya no está abierto, responde `cierre-ya-respondido` o `cierre-retirado` (T1-463).
  - **Concurrencia**: en la transacción se toman el pedido, los bienes `FOR SHARE` y las fotos `FOR UPDATE`, por id y con `lock_timeout`, y se vuelve a exigir todo. Una subida que empezó después de mirar el almacén adelantó `intentada_en`, así que da 409.
  - **Dos personas**: quien pidió no confirma ni rechaza (403 `separacion-de-funciones`), y la base lo impide también (`responde_otra_persona`, sin contar mayúsculas ni espacios de los bordes).
  - **Auditoría**: `pedir-cierre-de-fotos`, `confirmar-cierre-de-fotos` y `rechazar-cierre-de-fotos` sobre `bienes.cierre-de-fotos/<id>`, con las dos personas, cuándo y lo que respondió el almacén por cada foto (en el rechazo, lo que respondió al pedir), sin el nombre del archivo, que figura `[reservado]` (T1-499). Los motivos también figuran `[reservado]`, con el id de su fila en `textos_de_la_auditoria` (T1-536; en los registros de antes están en claro, porque la auditoría no se corrige); y `cerrar-fotos-perdidas` sobre cada observación. El actor es `usuario:<id>`; lo que marca el worker es `marcar-foto-fallida`, con el actor `sistema:bienes.conciliar-fotos`.
  - **Fotos sin conciliar** (`GET /bienes/fotos-sin-conciliar`): las `pendiente` con el último intento de hace más de `ESPERA_DE_LA_CONCILIACION_MS` (2 h: la hora mínima más el período de la tarea). No consulta el almacén, así que puede incluir fotos sanas que esperan a las perdidas de su línea.
  - **Por responder** (T1-417; `GET /bienes/cierres-de-fotos?porResponder=true`): los que el usuario puede confirmar o rechazar: abiertos, de su empresa, con todas sus fotos en su alcance y pedidos por otra persona (la misma comparación, sin mayúsculas ni espacios de los bordes, que da el 403 al responder). Cada uno con quién lo pidió, cuándo y el motivo. Paginados por id; el cursor es una cota y su fila no se lee, así que no dice si un pedido ajeno existe. No hay aviso: es una consulta.
  - **Retiro** (T1-417; `0018-retiro-del-pedido-de-cierre-de-fotos.sql`): quien pidió retira su pedido mientras esté abierto, con motivo escrito (422 `cierre-incompleto`). Queda `retirado`, que es final; ninguna foto cambia y todas quedan libres para otro pedido. Otra persona que lo ve recibe 403 `no-es-quien-pidio`; quien no lo ve, 404. Un pedido ya respondido, 409 `cierre-ya-respondido`; uno retirado no se responde ni se retira de nuevo (409 `cierre-retirado`). Responder y retirar toman la misma fila: a la vez gana una y la otra da 409. Se audita como `retirar-cierre-de-fotos` y publica su evento en la misma transacción. La base también exige que retire quien pidió (`retira_quien_pidio`) y con motivo (`retiro_completo`). Si quien pidió perdió el alcance sobre alguna de las fotos, no lo puede retirar (404): lo rechaza otra persona.
- **En discrepancia**: un bien con alguna observación. El listado del relevamiento (`GET /bienes/relevamientos`) lo dice en `enDiscrepancia` y el informe cerrado lo asienta, con sus observaciones.
- **Una sola oportunidad** (contrato 6.3.5): cerrado el informe inicial de la línea del bien, o si el bien entró a un informe cerrado (cualquiera sea su línea o su clase de hoy, T1-133), una observación nueva o una foto más se rechazan con 422 `informe-inicial-cerrado`. Solo suma fotos alguien de la empresa del bien (404 si no, como el alta). La observación y el cierre toman el mismo candado por empresa y línea (`pg_advisory_xact_lock`): ninguna entra a medio cerrar.
- **Autorización**: como el relevamiento, a través del bien (empresa, línea y ramal actuales). El alta toma la empresa del usuario, que tiene que ser la del bien (si no, 404); leer o sumar fotos por id carga la observación y su bien y llama `exigir` (404 si es de otro alcance, sin nombrar el bien); el listado filtra el alcance en SQL sobre el bien. Una observación no tiene ubicación propia que editar: si el bien cambia de ramal, la observación lo sigue.

## Cierre del informe conjunto (REQ-BIE-003, T1-76)

- Contrato 6.1.1, 6.1.4 a 6.1.6; 5.2.1 inc. 1; PBCG 3.2.2.2: el informe de existencia y estado de los bienes transferidos, con los contratos y gravámenes, que junto con los anexos 1 a 3 forma el inventario inicial. Contrato 6.1.2 (iii): incluye la identidad de los ocupantes de los inmuebles.
- **Cierre** (`cerrarInformeConjunto`, `POST /bienes/informes-conjuntos` con `{ linea, motivo }`): uno por empresa y línea (409 el segundo). Exige escribir en la línea entera (sin ramal: quien está restringido a algunos ramales no lo cierra; 404 fuera del alcance) y toma la empresa del usuario. Toma cada bien transferido vigente de la empresa en la línea con su relevamiento, sus observaciones y sus ocupaciones; no se cierra con bienes «no relevados» (422 `informe-con-bienes-sin-relevar`, cada uno en `errores`) ni sin bienes (422 `informe-sin-bienes`).
- **Identidad de los ocupantes** (Ley 25.326): entra al informe solo por `identidadesDeOcupantes` de T1-88, con el rol `datos_reservados` (403 sin él: el informe no se genera; la ruta lo exige también en `config.permiso`), el motivo obligatorio (422) y un registro de auditoría `leer` por ocupación leída: solo las de los bienes del informe, de su empresa, aunque el usuario alcance otras (T1-133; Ley 25.326, art. 4), y todas las de esos bienes aunque la ocupación haya quedado con otra línea u otro ramal porque el bien cambió de línea antes del cierre (T1-199). Todo va en una transacción: si el cierre falla, tampoco quedan esas lecturas. La respuesta del cierre es el documento para el Concedente, con `identidad` en cada ocupación y `cache-control: no-store`; el informe guardado (`bienes.informes_conjuntos.contenido`), su auditoría y el evento no la llevan.
- **Lectura**: `GET /bienes/informes-conjuntos/:id` devuelve el informe tal como se cerró, sin la identidad; `POST /bienes/informes-conjuntos/:id/documento` con `{ motivo }` arma el documento otra vez, con la identidad que guarda hoy `bienes.ocupantes`, por la misma función de T1-88. El listado filtra el alcance (empresa y línea) en SQL y no trae el contenido.
- **Efectos**: el cierre cumple el reloj de los 120 días (la tarea no avisa más por esa empresa y línea) y cierra la oportunidad de observar (contrato 6.3.5): guarda cada bien del informe con la línea y la clase que tenía (`bienes.bienes_de_informe_conjunto`, T1-133). El informe no cambia ni se borra; congelarlo para el Acta de TdP es REQ-BIE-006.
- **Pendientes**: la edición de un relevamiento después del cierre no está bloqueada (el informe guardado no cambia); `apps/api` todavía no le pasa el almacén ni `tamanoMaximoDeArchivo` al plugin de bienes (T1-136): hasta entonces, cargar fotos responde 503; la conciliación de las fotos `pendiente` (reintento o marca de fallida) queda para una tarea del worker.

## Inventario inicial del Acta de TdP (REQ-BIE-006, T1-77 y T1-167)

- Contrato 5.4.2 y 1.1.1.158; PBCG 2.1.1.1 y 2.1.1.16: el Acta de TdP la firman el concesionario, el Concedente y BCyL y va acompañada del inventario de la cláusula 6.1 firmado por representantes de las partes, sin decir qué tipo de firma (hallazgo C-121). [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md), opción A + D: el acta se firma fuera del sistema y el sistema no fabrica ni afirma firmas.
- **Lo pide una persona y lo confirma otra** (T1-476; PBCG 2.1.1.1; contrato 5.4.2 y 9.6.7; `plan/decisiones.md`, 2026-12-25; `pedidosDeCongelamiento.ts`): congelar no tiene vuelta atrás y la fecha del acta abre los dos años de la línea de base. Es la única forma de congelar: no hay ruta ni función que lo haga sin la otra persona, y la base tampoco lo permite (T1-478).
  - **Pedir** (`pedirCongelamiento`, `POST /bienes/pedidos-de-congelamiento` con `{ linea, fechaDelActa, referenciaDelActa }`): exige lo mismo que congelar (abajo) y no congela nada. Guarda la huella de lo que se congelaría. Uno solo abierto por empresa y línea: con otro, 409 `pedido-de-congelamiento-abierto`.
  - **Mirar** (`GET /bienes/pedidos-de-congelamiento/:id`): mientras está abierto, `seCongela` trae el contenido que se congelaría ahora, su huella y `cambio`, que dice si ya no es lo que se pidió o si el pedido no tiene el valor al azar de la huella (T1-564). No compara con el acta de la red: eso se hace al pedir y al confirmar.
  - **Confirmar** (`confirmarCongelamiento`): solo otra persona (403 `separacion-de-funciones`). Con el candado tomado vuelve a comparar con la red (409 `acta-distinta-de-la-de-la-red`) y a calcular la huella: si no es la del pedido, 409 `contenido-cambiado`, no congela nada y el pedido sigue abierto hasta que se rechace o se retire. El contenido puede cambiar si el maestro de un bien suma una versión que rige desde el cierre del informe o desde antes, por ejemplo una edición que estaba en curso al cerrar. El inventario, el pedido, las dos auditorías y los dos eventos van en una sola transacción. `congeladoPor` es quien confirmó y `pedidoPor`, quien pidió; el registro del congelamiento lleva a los dos y la verificación los compara.
  - **Rechazar y retirar**: rechaza otra persona (403 `separacion-de-funciones`) y retira solo quien pidió (403 `no-es-quien-pidio`), los dos con motivo (422 `motivo-obligatorio`; hasta 1000 caracteres). La línea se puede volver a pedir. El motivo es texto libre y queda solo en su columna, marcada como reservada: no va en los eventos, y en la auditoría figura `[reservado]`.
  - **La misma persona**: se compara el id de usuario sin espacios ni mayúsculas (`esLaMismaPersona`; en la base, `bienes.es_la_misma_persona`). Las dos comparan igual, con los mismos espacios y sin depender de la configuración regional de la base; un test recorre los mismos casos en las dos.
  - **A la vez**: pedir, confirmar, rechazar y retirar toman primero el mismo candado, el del informe de la empresa y la línea, y con él vuelven a leer el pedido. De dos respuestas a la vez vale la primera; la otra, 409 `pedido-ya-respondido`.
  - **Lo congelado antes en un solo paso** (T1-478): hasta esa tarea había una ruta con la que congelaba una sola persona. Esos inventarios siguen valiendo, con `pedidoId` y `pedidoPor` nulos: se leen, se verifican y se exportan, y se les puede cargar el acta y las comunicaciones. Si la línea tenía un pedido abierto, quedó `sin_efecto` con el id de ese inventario: se sigue leyendo y no se responde. La aplicación ya no deja ninguno así ni publica `bienes.congelamiento-sin-efecto`.
- **Qué se congela** (`loQueSeCongela`, al pedir y otra vez al confirmar; lo guarda la confirmación con `guardarInventarioInicial`): uno por empresa y línea (409 el segundo). Exige ser del concesionario (403), escribir en la línea entera (sin ramal; 404 fuera del alcance) y toma la empresa del usuario. Sale del informe conjunto cerrado de la línea (422 `informe-conjunto-abierto` si no está cerrado; contrato 6.1) y toma el mismo candado por empresa y línea. Toma cada bien transferido vigente de la línea con lo del informe (existencia, relevamiento, observaciones con `enDiscrepancia`, ocupaciones sin la identidad de los ocupantes) más su versión del maestro, su km y su estado. Sin bienes, 422 `inventario-sin-bienes`. Sin la fecha (no futura) o la referencia del acta, o con el carácter nulo en la referencia, 422 `acta-invalida` (`validarActa`). Guarda el contenido y su huella **sin partes ni firmas**: el pedido y el inventario dan la huella para imprimirla en el acta antes de firmarla. Un cuerpo con las `firmas` de T1-77 se descarta.
- **La misma acta que la red** (`exigirActaDeLaRed`, T1-432; al pedir y al confirmar; contrato 5.4.1 y 5.4.2; PBCG 2.1.1.1): cada línea tiene una sola Acta de TdP. Si la red de la línea ya confirmó la suya, congelar con otra fecha u otra referencia responde 409 `acta-distinta-de-la-de-la-red`, que dice cuál es la de la red, y no congela nada. Vale para el inventario de cualquier empresa en esa línea. El caso inverso lo controla la red al confirmar, contra el inventario de la concesionaria.
  - **El puerto:** `actaDeLaRed`, opcional en las dependencias del plugin, con el tipo `LeerActaConfirmadaDeLaRed` de `@crm/red-ferroviaria/contratos`. Lo conectan la API (T1-454) y los datos de prueba (T1-457). Sin él **no se congela** (T1-458): pedir y confirmar el pedido responden 503 `acta-de-la-red-sin-conexion`, después de autorizar y de controlar el acta, el informe y que la línea no esté congelada, y no guardan nada: ni el inventario, ni el pedido, ni su auditoría, ni sus eventos. El pedido que se quiso confirmar sigue abierto. Si la lectura falla, sale el error (500, sin su detalle) y tampoco se guarda nada: solo `null` dice que la red no tiene acta. Rechazar, retirar, mirar y listar pedidos no la necesitan.
  - **La comparación** (`exigirLaDeLaRed`, en `dominio/lineaDeBase.ts`): la fecha y la referencia tienen que ser iguales, con la referencia sin los espacios de los bordes. Es la misma regla con que la red compara la de bienes. Los dos módulos guardan igual: la fecha `AAAA-MM-DD` y la referencia sin esos espacios, de hasta 300 caracteres. «ACTA N.º 1» y «Acta N.º 1» son actas distintas, y también dos referencias con distintos espacios adentro.
  - **Un acta de la red pendiente no frena a bienes** (decidido por la sesión de revisión en la PR #482): solo cuenta la confirmada. Si bienes se congela con otra, la que ya no se puede confirmar es la de la red: hay que descartarla y registrarla de nuevo.
  - **Orden, para que dos congelaciones a la vez no terminen distintas ni se traben:** el candado de bienes (el del informe conjunto de la empresa y la línea), después el de la red, que lo toma la lectura, y recién ahí auditar e insertar. Si la red está confirmando, bienes espera y lee el resultado; si bienes llegó primero, la red espera y ve el acta de bienes. La transacción tiene que ser READ COMMITTED: con otro nivel la lectura de la red lanza un error. Quien pase su propia transacción a `pedirCongelamiento` o a `confirmarCongelamiento` no puede haber auditado antes en ella.
- **Las constataciones que quedan anteriores a la TdP** (T1-369; contrato 9.6.7 y 5.4.2; ADR 0017; `constatacionesAnterioresALaTdp.ts`; `0027-constataciones-anteriores-a-la-tdp.sql`): un acta de constatación ya adjunta puede quedar anterior al Acta de TdP que pasa a regir. El congelamiento no se rechaza: confirmarlo la marca en su misma transacción.
  - **Cuáles**: las de reclamos de esa empresa y esa línea, y las de bienes del contenido que pasan a tener este inventario como línea de base, sea cual sea la línea del reclamo. Se mide contra la TdP que rige (`tdpQueRige`, abajo), con el mismo límite: la misma fecha no se marca. Una marca por constatación: un congelamiento posterior no la repite ni la cambia.
  - **Qué hace**: el acta marcada no da el escudo del 9.6.7, tampoco si se confirma después. Su estado sigue contando para marcar un deterioro. «Para revisión» es solo visibilidad: no hay un estado de revisión, ni ruta que la resuelva, ni forma de levantarla.
  - **Quién la ve**: quien lee el reclamo, en `evaluacion.constatacion.anteriorALaTdp` (la fecha de esa TdP; sin la marca, el campo no está) y en los detalles; y quien congela, en la respuesta de la confirmación: `constatacionesAnterioresALaTdp` trae el `total` y la lista solo de las de reclamos que puede leer (contrato 7.2.10.2).
  - **Queda asentado**: un registro `marcar-constatacion-anterior-a-la-tdp` por marca, sobre `bienes.reclamo/<id>`, y un evento `bienes.constatacion-anterior-a-la-tdp-marcada` con la calificación que queda. El registro del congelamiento y la huella del inventario no cambian, y la verificación del reclamo tampoco: no comprueba la marca.
  - **El candado de las constataciones de la empresa** (`candadoDeLasConstataciones.ts`): congelar lo toma exclusivo; adjuntar un acta, dar de alta un reclamo y editarlo, compartido. O el acta se guardó antes y se marca, o el congelamiento terminó antes y adjuntar responde 422 con la TdP nueva. El alta y la edición leen el reclamo después de tomarlo: la calificación que auditan, publican y devuelven es la que dejó el congelamiento. Es por empresa: la línea del reclamo puede no ser la que se congela.
  - **Si hay un congelamiento en curso**, esos tres pasos lo esperan hasta `ESPERA_DEL_CANDADO_MS`; pasado el tope, 409 `reclamo-ocupado`, que dice que se está congelando un inventario inicial, sin guardar ni subir nada. Congelar espera a las actas que se estén subiendo (`PLAZO_DE_SUBIDA_MS` cada una), y mientras tanto los demás esperan detrás. Una edición que no cambia nada no espera.
  - **Los pasos que no lo toman**: confirmar el acta lee la calificación después de auditar, con la cabeza de la auditoría tomada, y congelar también audita antes de guardar nada: ven lo que dejó el otro. Comunicar la huella y verificar la constatación no auditan, publican ni devuelven la calificación. Leer y listar la calculan en una sola consulta.
  - **Orden de los candados**, cada paso con los que necesita: la fila del reclamo; el bien (`FOR SHARE`: el alta, y la edición si cambia el bien); el del informe de la línea; el de la empresa; el del acta de la red; el de la huella del acta; y la cabeza de la auditoría. Congelar toma el del informe, el de la empresa, el de la red y la cabeza, y nunca la fila de un reclamo ni la de un bien. Quien toma el del informe para otra cosa (las observaciones, la conciliación de fotos, el cierre del informe y los pedidos de congelamiento) no toma el de la empresa.
  - **Límite**: no revisa lo que se congeló antes de la migración `0027`.
- **Huella**: SHA-256 del JSON canónico (claves ordenadas, `dominio/huella.ts`) del contenido: empresa, línea, informe conjunto, fecha y referencia del acta, los bienes y el valor al azar (abajo). El inventario no cambia ni se borra (la base lo rechaza); los cambios posteriores son versiones nuevas del inventario vivo.
- **La huella no deja probar nombres** (T1-564; REQ-BIE-005 y REQ-PLA-003; Ley 25.326, arts. 4 y 9; ADR 0017, que no cambia; `0025-valor-al-azar-del-inventario.sql`): la huella sale en el acta, en la auditoría, en los eventos y en el pedido, y el contenido lleva nombres. Sin nada más, quien conoce el resto prueba nombres hasta que la huella coincide. Por eso el contenido lleva un campo más, `sal`: 32 bytes al azar (`nuevaSal`, `randomBytes`), siempre en hexadecimal en minúsculas.
  - **Uno por pedido.** Se genera al pedir y se guarda en `pedidos_de_congelamiento.sal`. Al mirar el pedido y al confirmarlo se usa el guardado. Un pedido nuevo lleva otro, así que su huella es otra aunque nada más cambie.
  - **Dónde está**: en esa columna y dentro de `inventarios_iniciales.contenido`, las dos marcadas `reservado`. No va a la auditoría, a los eventos, al log ni a otra tabla. PostgreSQL cita en el error la fila que rechaza: `sinCitarLaFila` le saca ese texto al que sale de pedir, confirmar, rechazar y retirar, y deja el código, la tabla y la restricción.
  - **Por dónde sale**: por las dos rutas que devuelven el contenido, siempre junto con los nombres: `GET /bienes/inventarios-iniciales/:id` (cualquier rol que lea la línea entera) y `GET /bienes/pedidos-de-congelamiento/:id` mientras está abierto (solo el concesionario). Quien lee el contenido comprueba la huella por su cuenta, y la exportación con los reservados también lo lleva.
  - **Lo de antes de la 0025**: un pedido abierto no se confirma (409 `pedido-sin-valor-al-azar`, y al mirarlo `cambio` es `true`): se rechaza o se retira, y se pide de nuevo. Un inventario ya congelado queda como está, con la misma huella y la misma verificación; con esos sí se pueden probar nombres.
- **Encadenada** (ADR 0017, D): el congelamiento, la carga del acta y cada comunicación se auditan (`auditar`, en la misma transacción) con la huella del contenido (y la del PDF y la de la constancia), y el inventario, el acta y cada comunicación guardan la `secuencia` y la `huella` de ese registro (`registro` en la API).
- **Acta firmada** (`cargarActaDelInventarioInicial`, `POST /bienes/inventarios-iniciales/:id/acta` con `{ archivo: { tipo, contenido }, constancias }`): el PDF del acta firmada (base64) va al almacén (`subir` de `@crm/archivos`: SHA-256 y bloqueo COMPLIANCE) en `bienes/<empresa>/inventarios-iniciales/<id>/actas/<aii>.pdf`, y el acta guarda clave, versión, huella y tamaño. Junto al PDF, la **constancia de quién firmó según el acta** de cada parte (`concesionario`, `concedente`, `bcyl`): representante, cargo y fecha que figuran en el acta (no antes del acta ni futura) y, si se carga, su `documento`, que es un dato personal: va a la tabla reservada y ninguna ruta lo devuelve (T1-499, abajo), con quién la cargó y cuándo. Ningún campo se llama «firma»: quién firmó lo verifica una persona mirando el PDF. Sin las tres partes o sin el PDF, 422 `acta-incompleta` con todas las faltas. Una sola por inventario (409); no se edita ni se borra (la base lo rechaza). El contenido tiene que seguir dando su huella (409 si no).
- **Comunicación de la huella** (`registrarComunicacionDeLaHuella`, `POST /bienes/inventarios-iniciales/:id/comunicaciones` con `{ medio, destinatarios, fechaDeEnvio, constanciaDeEnvio: { tipo, contenido } }`; contrato 34.3): medio (`carta_documento`, `nota_con_cargo` o `correo_electronico`), destinatarios (`cnrt`, `concedente`, `bcyl`, sin repetir), fecha de envío (no antes del acta ni futura) y la constancia de envío o recepción en PDF, al almacén con su huella en `…/comunicaciones/<chi>.pdf`. Se comunica la huella del contenido y la del PDF del acta: sin el acta cargada, 422 `acta-sin-cargar`; con faltas, 422 `comunicacion-incompleta`. Puede haber varias (una por destinatario o por medio), hasta `TOPE_DE_COMUNICACIONES` (30) por inventario: las tres partes del 34.3 con reenvíos de sobra, y cada una suma un PDF y un registro que la verificación lee y comprueba. Pasado el tope, 422 `tope-de-comunicaciones` sin subir nada (se controla antes de subir el PDF y otra vez con el candado del acta, en la transacción). No se editan ni se borran.
- **Antes de subir nada** (lo que entra en COMPLIANCE no se borra), en los dos pasos: el inventario se busca con la empresa del usuario (nunca la del cuerpo) y se llama `exigir(usuario, "escribir", …)` con su empresa y línea (404 si es de otra empresa o está fuera del alcance; `cnrt`, 403 por el permiso de la ruta); solo `application/pdf` (415; el almacén acepta también JPEG y PNG), con la firma del formato (415); hasta `tamanoMaximoDeArchivo` (413); y el almacén configurado (503 `almacen-no-configurado`: `apps/api` todavía no se lo pasa, T1-136). Si el almacén falla o guarda otro archivo, 502 y no se registra nada.
- **PDF huérfanos** (T1-217; ADR 0002): el PDF del acta y la constancia de envío se suben antes de la transacción que inserta el acta o la comunicación; si esa transacción falla (por ejemplo, dos cargas del acta a la vez: la segunda da 409), el archivo queda en el almacén COMPLIANCE y no se puede borrar. Por eso, antes de subir, una transacción corta registra la **intención** del PDF en `bienes.intenciones_de_pdf_del_acta` y la audita (`registrar-intencion-de-pdf`, recurso `bienes.pdf-del-acta/<id>`): inventario, empresa, línea, tipo (`acta` o `constancia-de-envio`), el acta o la comunicación que la va a nombrar, clave, huella, tamaño, quién y cuándo. Estados: `pendiente` (registrada, todavía sin asentar); `asentada` (la transacción que inserta el acta o la comunicación la marca así, con la fila bloqueada; si ya no estaba pendiente porque la carga tardó más que la antigüedad mínima, 409 y no se registra nada); `huerfana` (la conciliación encontró el archivo y ninguna fila lo nombra: queda en el almacén y la auditoría guarda la versión y la huella encontradas); `fallida` (la conciliación no encontró el archivo). Las tres últimas son finales. La conciliación (`conciliarPdfsDelActa`, tarea `bienes.conciliar-pdfs-del-acta` de `crearTareaDeConciliarPdfsDelActa({ almacen, reloj? })` en `src/worker.ts`, cada hora en el minuto 37, hora de Buenos Aires; exige `consultar` al armarse) toma en lotes de 500 las pendientes registradas hace más de una hora (`ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS`), una por transacción con `for update skip locked`, consulta cada clave con `almacen.consultar` y la marca `huerfana`, `asentada` (si una fila la nombra) o `fallida`, auditada con el actor `sistema:bienes.conciliar-pdfs-del-acta`; un error del almacén la deja pendiente para la próxima corrida, con un log sin contenido. Un PDF huérfano no es parte del acta: la verificación no lo mira. Cada marca publica `bienes.pdf-del-acta-conciliado` en la misma transacción que la audita (T1-400).
- **Conciliación de PDF borrados, con otra huella o que llegaron tarde** (T1-299; `0014-conciliacion-de-pdfs-borrados-huella-distinta-y-fallidas.sql`): la huella que decide es siempre el SHA-256 **recalculado** del contenido de la versión exacta (leído en streaming por su `urlFirmada`, con plazo `PLAZO_DE_LA_LECTURA_DE_UN_PDF_MS`), nunca el metadato `sha256` de `consultar`, que escribe quien sube y va aparte en la auditoría (`huellaDelMetadato`). Dos estados nuevos, finales y con **alerta** (log `error` con la intención, la clave, la versión y las huellas, nunca el contenido): `borrada-con-retencion` (una marca de borrado tapa la versión retenida, vista con `versionesDe` de T1-298: indicio de manipulación; la auditoría `marcar-pdf-borrado-con-retencion` guarda `retenida: { version, huella }` y el id de la marca) y `huella-distinta` (el archivo está con otro contenido; `marcar-pdf-con-huella-distinta` con `encontrado: { version, huella, huellaDelMetadato }` y la huella de la intención). `asentada` y `huerfana` exigen que la huella recalculada sea la de la intención; un objeto sin el metadato de `subir` se resuelve por su contenido. `fallida` deja de ser final: cada corrida vuelve a mirar, después de las pendientes, las fallidas registradas hace menos de `TOPE_PARA_REEXAMINAR_UNA_FALLIDA_MS` (30 días: una subida tardía legítima aparece en minutos u horas, y el tope cubre un corte largo del almacén a costa de una o dos consultas por fallida por hora); si el archivo apareció, la pasa a `asentada`, `huerfana`, `huella-distinta` o `borrada-con-retencion` (la auditoría lleva `estadoAnterior: "fallida"`); si sigue ausente, no audita, no loguea y no la cuenta en el resultado. Pasado el tope, `fallida` es final. El resultado suma `borradasConRetencion` y `huellasDistintas` solo si la corrida dejó alguna. La tarea exige además `versionesDe` al armarse.
- **Comprobación del almacén antes de marcar PDF** (T1-400; contrato 5.4.2; `pdfsDeControl.ts` y `comprobacionDelAlmacen.ts`): los tres controles de las fotos (T1-393, arriba), con los PDF `asentada` en lugar de las fotos `guardada`, por `registrada_en` y con la versión que registró el acta o la comunicación que los nombra. (1) El más reciente está en el almacén del worker, con su versión y en COMPLIANCE, en toda corrida. Si no, no se marca ninguna intención y la corrida lanza `AlmacenSinComprobar` con el `intencionId`. Sin ninguno no se marca `fallida` ninguna: siguen `pendiente`, va un `warn` con cuántas hay en el lote y la corrida termina bien; las que están en el almacén se resuelven por su contenido. (2) Los topes de falla sistémica por línea y del lote entero y el máximo de 10 por línea, sobre las `pendiente`; las `fallida` que se vuelven a mirar no cuentan, pero en una línea que superó el tope por mayoría tampoco se tocan. (3) El asentado más cercano a cada pendiente, con la misma regla: si falla, sus pendientes solo pueden quedar `asentada`, sin ninguna otra marca (tampoco `huerfana`), y las demás se concilian. Una posible manipulación de una trabada se alerta igual, en cada corrida. Las `fallida` que se vuelven a mirar no tienen control. Los límites son los de las fotos, y una trabada que no se puede asentar se cierra a mano (T1-534, abajo). Un PDF que está no queda `fallida` por no cumplir la retención, pero cuenta para los topes.
- **Cierre manual de un PDF pendiente** (T1-534; contrato 5.4.2; ADR 0002; `aplicacion/cierreDePdf.ts`; `0023-cierre-manual-de-los-pdf-del-acta.sql`): el pliego no lo prevé, la regla es del sistema, la de las fotos (T1-398 y T1-423). Un usuario del concesionario pide cerrar **un** PDF `pendiente`, con motivo escrito, y **otro** lo confirma o lo rechaza con el suyo; quien pidió lo puede retirar. Lo mismo lo exige la base.
  - **Cómo queda**: en el estado que le daría la conciliación por lo que se encuentra (`decidir`, la misma función), y el pedido lo dice antes en `quedaria`: `fallida` si no está; `huerfana` si está y ningún acta ni comunicación lo nombra; `huella-distinta` si lo que hay no es lo que se registró; `borrada-con-retencion` si alguien lo borró. Nunca `asentada`: si está bien y un documento lo nombra, 422 `pdf-bien-guardado`. Ningún archivo se borra ni se mueve, y la auditoría guarda la versión y la huella encontradas.
  - **El almacén** se mira al pedir y de nuevo al confirmar, fuera de la transacción: el asentado más reciente tiene que estar bien siempre, y además el más cercano o, si se perdió, el siguiente sano de cada lado, salteando hasta 10 perdidos seguidos **por cada lado** (T1-423): 10 de uno y 10 del otro no lo superan; con 11 del mismo lado no se cierra, tampoco si el PDF está en el almacén con su contenido. Si no, 503 `almacen-sin-comprobar` y no se cierra nada. **Si en la clave del PDF está el contenido que se registró (la huella recalculada es la de la intención), no se exige uno sano de cada lado**: ese contenido prueba que el almacén es el suyo mejor que un vecino. Sin esto, un huérfano anterior a la primera acta asentada no saldría nunca. Los asentados que se saltean se dicen igual.
  - **Al confirmar** tiene que ser lo mismo que al pedir: el hallazgo, la versión y la huella (409 `pdf-con-otro-hallazgo`) y ningún asentado salteado que el pedido no diga (409 `controles-distintos`; el nuevo queda registrado igual, en su propia transacción).
  - **El asentado que se perdió** queda en `pdfs_asentados_perdidos`, una vez por hallazgo, auditado con `registrar-pdf-asentado-perdido` sobre `bienes.pdf-del-acta/<id>`: sigue `asentada`. La lista (`GET /bienes/pdfs-asentados-perdidos`) muestra el último hallazgo nuevo. Si es de otra empresa o está fuera del alcance, el pedido lo cuenta sin sus ids y con `subidaEn`; y su registro, su evento y su lista no dicen quién pidió ni qué (contrato 7.2.10.2). La auditoría del pedido sí lleva todos los controles: ninguna ruta los muestra.
  - **Después**: cerrada la última trabada, la conciliación siguiente termina bien. Una que quedó `fallida` hace menos de 30 días desde que se registró la vuelve a mirar la conciliación, como a cualquier fallida.
  - **Auditoría**: `pedir-`, `confirmar-`, `rechazar-` y `retirar-cierre-de-pdf` sobre `bienes.cierre-de-pdf/<id>`, y `cerrar-pdf-pendiente` sobre la intención. Los motivos van a la tabla reservada (abajo).
  - **Sin conciliar** (`GET /bienes/pdfs-sin-conciliar`): las `pendiente` registradas hace más de 2 h. No consulta el almacén.
  - **Límites**: si se perdió el asentado más cercano, un PDF que falta no se cierra sin uno sano antes y otro después. Con ese 503 no se registra nada: el asentado que falta no entra a la lista de los perdidos y queda solo en el log de error de la API, que dice cuál buscar. Si el sistema usó otro almacén durante un tiempo y volvió, dos personas pueden cerrar como perdido uno que está en ese otro: por eso la ruta de confirmar pide mirar los salteados y si cambió la configuración. Una lectura que no termina en 30 s o una clave con más de 100 versiones dan 503. No hay pantalla.
- **Errores de una intención** (T1-400): si la base rechaza la escritura de una, su transacción se deshace, va al log sin el mensaje y las demás se concilian; si el error no es transitorio, la corrida lanza al final `ConciliacionConErrores` con el `intencionId` y el código. **Tope de tamaño**: `crearTareaDeConciliarPdfsDelActa` recibe `tamanoMaximoDeArchivo` en bytes; por omisión, 50 MiB. `apps/worker` le pasa el de `ARCHIVOS_TAMANO_MAXIMO_MB`, la misma variable que lee la API (T1-409). Bajarlo, o que el worker tenga uno menor que la API, no marca como distinto un PDF ya aceptado (T1-533): la conciliación y el cierre manual (T1-534), al pedir y al confirmar, comparan con el mayor entre el tope configurado y el tamaño registrado en la intención. Uno del tamaño registrado se decide siempre por su huella. La lectura sigue acotada: el tamaño registrado son los bytes que recibió la API, que no pasan el tope con que se aceptaron, y no se puede cambiar. La tarea exige además `retencionMinimaDesde` al armarse.
- **Re-subidas, lecturas que no terminan y claves con más de 100 versiones** (T1-354; `0015-lecturas-vencidas-de-los-pdf-del-acta.sql`): con la huella recalculada igual a la de la intención, la conciliación mira además el historial de la clave (`versionesDe`): si hay otras versiones o marcas además de la vigente, el PDF se escribió más de una vez (`subir` escribe una sola): con una marca de borrado en el medio (alguien lo borró y lo volvió a subir, aun con los mismos bytes) queda `borrada-con-retencion` con `motivo: "re-subida-despues-de-un-borrado"`; sin marca, `huella-distinta` con `motivo: "otras-versiones-en-la-clave"`; las dos con el `historial` en la auditoría y una alerta. Si una fila del acta o de una comunicación nombra la clave con otra versión (o es otro documento que el de la intención), `huella-distinta` con `motivo: "no-es-la-version-registrada"` y `registrado: { documentoId, version }`, y alerta: nunca `asentada`. Un objeto cuyo tamaño en HEAD pasa el mayor entre el tamaño máximo de archivo (`tamanoMaximoDeArchivo`, 50 MiB por omisión) y el registrado en la intención (T1-533) queda `huella-distinta` con `motivo: "tamano-distinto"` sin bajarlo; uno de otro tamaño que cabe se baja para dejar su huella recalculada. La lectura se corta al pasar el tamaño esperado (el de la intención, o el de HEAD si es otro; HEAD sin ContentLength da 0 y se usa el de la intención): un contenido que no termina queda `huella-distinta` (`tamano-distinto`) sin esperar el plazo. Si el plazo de lectura vence, la intención sigue como estaba y suma una lectura vencida (`lecturas_vencidas`, que el trigger solo deja subir de a una sin cambiar el estado); desde `LECTURAS_VENCIDAS_PARA_ALERTAR` (3) corridas seguidas, alerta (log `error` con `lecturasVencidas`) en vez de `warn`. Un corte por la señal de la corrida (el worker se apaga) no cuenta. Una clave con más de 100 versiones y marcas (`versionesDe` de `@crm/archivos` no la lista truncada y lanza) da una alerta con `motivo: "demasiadas-versiones"` y la intención sigue como estaba. **Límite**: la conciliación no vuelve a mirar una intención `asentada`; borrar y volver a subir el PDF de un acta ya asentada lo detecta la verificación del inventario (T1-356, abajo).
- **Verificación** (`POST /bienes/inventarios-iniciales/:id/verificacion`): recalcula la huella del contenido y la compara con la guardada y con el registro del congelamiento, que también tiene que repetir las columnas de la línea de base de la fila (`empresa_id`, `linea`, `informe_conjunto_id`, `fecha_del_acta`, `referencia_del_acta`, `bienes`, `en_discrepancia`, `congelado_por`, `congelado_en` y el fin de la línea de base recalculado desde `fecha_del_acta`; contrato 5.4.2 y 9.6.7: el detalle nombra las columnas distintas); lee el PDF del acta y cada constancia de envío con `almacen.leer` (que verifica su SHA-256) y compara la huella del contenido, la del PDF, las constancias de las partes y cada comunicación contra su registro encadenado, que comprueba `comprobarRegistro` de `@crm/auditoria` (T1-182: sigue en la cadena con su huella y la cadena es íntegra hasta él) sin leer el esquema `auditoria`. Responde `integro`, `comprobaciones` (qué se comprobó: `contenido`, `pdf-del-acta` o `constancia-de-envio`; contra qué: `huella-guardada`, `almacen`, `registro-del-congelamiento`, `registro-de-la-carga-del-acta` o `registro-de-la-comunicacion`; si coincide y el detalle), `actaCargada`, `comunicadaA`, `faltaComunicarA` y `autoria` (quién firmó lo verifica una persona mirando el PDF). Cruza los registros `cargar-acta` y `comunicar-huella` del inventario, leídos con `historialDelModulo("bienes")` de `@crm/auditoria` (T1-187, sin huellas), con las filas del acta y de las comunicaciones por secuencia, acción y recurso: un registro sin fila, una fila que apunta a un registro que no es uno de esos o dos filas con el mismo registro dan una comprobación con `coincide: false` y la secuencia en el detalle (T1-216). Reescribir el contenido, la huella, las constancias o las columnas de la fila, o borrar o desenganchar el acta o una comunicación, aun saltando los triggers, da `integro: false`: no coinciden con lo encadenado. Una clave del almacén inválida o de otro almacén en una fila (`clave-invalida`, `clave-de-otro-almacen`) también da `integro: false`, no un error; un error del almacén que no dice nada del archivo (sin conexión) sigue siendo un error. La verificación toma el candado del acta, así no ve una carga a medias. El resultado queda en la auditoría (`verificar`). Con el acta cargada y sin almacén, 503.
- **Verificación: tope y lectura sin el candado del acta** (T1-294; contrato 5.4.2, 7.2.10.2, 9.6.7 y 34.3; ADR 0017, A + D): la ruta pide solo el permiso de leer, y cada verificación lee los PDF del almacén, recorre la cadena y deja un registro `verificar` que toma la cabeza global de la cadena; sin cota, cualquiera que pueda leer el inventario frenaría las escrituras auditadas y haría crecer la cadena con cada pedido. Por eso, en este orden: (1) se carga el inventario y se llama `exigir` antes de contar, auditar o leer nada: uno de otra empresa (o fuera del alcance) y uno que no existe dan el mismo 404, sin fila en el tope, sin registro y sin leer el almacén, también con el tope agotado (no hay oráculo 404/429); (2) se cuenta para el tope, `TOPE_DE_VERIFICACION_DEL_INVENTARIO` = **20 verificaciones por usuario e inventario cada 3600 s** (ventana deslizante; quien sigue la carga del acta y las comunicaciones verifica unas pocas veces por hora: deja margen y acota lo que un usuario suma a la cadena por inventario a 20 `verificar` y un rechazo por hora), en la tabla propia `bienes.verificacion_del_inventario_intento` (migración 0016) con la hora del reloj inyectado, en una transacción corta con un candado propio por usuario e inventario (`pg_advisory_xact_lock`, distinto del del acta), así una ráfaga concurrente no pasa junta; el intento se anota antes de leer el almacén y la cadena y cuenta aunque después falle; pasado el tope, **429** (`demasiadas-verificaciones`) sin leer el almacén ni la cadena y sin anotar intento: el rechazo se audita (`verificar-limitada`) a lo sumo una vez por ventana, con su marca en la misma tabla, bajo el mismo candado. La misma transacción purga las filas de ese usuario e inventario que salieron de la ventana: por cada par quedan a lo sumo 20 intentos y una marca, y la tabla no crece sin cota; (3) se leen los PDF sin transacción abierta; (4) las filas y los registros se leen en una transacción `repeatable read`, **sin el candado del acta**: una sola foto en la que una carga del acta o una comunicación en curso se ve entera o no se ve (su fila y su registro se escriben en la misma transacción), así la verificación no frena la carga del acta ni la comunicación de la huella mientras recorre la cadena (lo que dice arriba del candado del acta quedó reemplazado por esto); el historial se pide solo con las acciones `cargar-acta` y `comunicar-huella` (filtro de T1-293), así los `verificar` previos no se leen y basta una página; (5) el registro `verificar` va en una transacción aparte después de leer, porque `auditar` toma la cabeza de la cadena con `select … for update`, que en `repeatable read` falla si otra escritura auditada la movió después de la foto. Ninguna comprobación se sacó: sigue diciendo qué comprobó y contra qué, y comparando las columnas de la línea de base con el registro del congelamiento.
- **Verificación: el historial de cada PDF** (T1-356; contrato 5.4.2 y 34.3; ADR 0002 y 0017; `historialDeLosPdfDelActa.ts`): la huella no alcanza, porque un PDF borrado y vuelto a subir con los mismos bytes tiene la misma, y `leer` sigue leyendo la versión registrada debajo de la marca. Por eso, de cada PDF (el del acta, `archivo_version`, y cada constancia, `constancia_version`) la verificación mira además el historial de su clave con `versionesDe`: `subir` escribe una sola vez, así que una clave sana tiene una sola entrada, la versión registrada. Si no, la comprobación contra `almacen` da `coincide: false` (y la verificación, `integro: false`) con el documento (`aii_…` o `chi_…`) y el motivo en el `detalle`; sale una alerta (log `error` de la solicitud, con el inventario, el documento, la clave, el motivo y las versiones; sin el contenido ni datos de personas) y el registro `verificar` suma `historiales`: por cada PDF, `motivo`, `registrada`, `versionVigente`, `otrasEntradas` (cuántas) e `historial` (versión, si es marca de borrado y fecha). Motivos: `borrada-con-retencion` (la marca está encima), `re-subida-despues-de-un-borrado`, `otras-versiones-en-la-clave` (sin marca), `no-esta-la-version-registrada` y `demasiadas-versiones` (más de 100, reconocido con `esErrorDeVersionesExcedidas`; no se pagina, no se reintenta y no hay historial). Un acta sana no agrega `historiales`. **La respuesta no nombra la clave, ni un `VersionId`, ni el bucket**: la lee cualquier rol con lectura, la CNRT incluida. Vale para todos los detalles contra `almacen`, sanos o no (historial, contenido, `sin-permiso` y el tope de versiones), con textos propios: los mensajes de `@crm/archivos` nombran la clave y no se copian. Las claves y las versiones quedan completas en el log y en la auditoría: el registro `verificar` guarda las mismas `comprobaciones` de la respuesta y suma `archivos`, con el documento, la clave, la versión y los `motivos` (vacío si está sano) de cada PDF. Un error de lectura que corta la verificación con un código de `@crm/archivos` que no se reconoce también sale sin el mensaje que nombra la clave, que va al log. Entre todos los PDF entran a lo sumo `TOPE_DE_ENTRADAS_AUDITADAS` (600) entradas, las más nuevas de cada uno y siempre su primera marca de borrado (cuándo se borró por primera vez), para no pasar los 128 KiB de `LIMITES_DE_AUDITORIA`: si no, reescribir todas las claves haría fallar la verificación. **Si la verificación falla después de ver una manipulación, o un historial que el almacén no deja ver** (por ejemplo, no se puede leer otro PDF), eso se audita igual, en su propia transacción, con la acción `verificar-incompleta` (`inventarioId`, `historiales`, `alterados` y `sinVerificar`, cada uno solo si hay; sin `integro`, porque no terminó), y sale el error de la lectura (si es del almacén, un `ErrorDelAlmacen` con la clave y el código, sin el original: T1-557); si esa auditoría también falla, va al log. Una verificación que termina no deja ese registro: la manipulación va una sola vez, en `verificar`. **El contenido que no es el registrado** (`huella-no-coincide`, `otro-archivo`, `clave-invalida`, `clave-de-otro-almacen` o `version-invalida`, por el almacén o por una fila reescrita) se anota y se alerta (log `error`) apenas se ve, antes de pedir el historial: si después falla el historial del mismo PDF o la lectura de otro, va en `alterados` (documento, clave, versión y motivo de cada PDF) de `verificar-incompleta`, aunque no haya historiales. En una verificación que termina no se repite: ya está en los `archivos` del registro `verificar`. Un PDF que el almacén no encuentra (`no-encontrado`) se anota recién cuando el historial respondió y no mostró ya una manipulación: `leer` da el mismo 404 si falta el bucket, y una falla de lectura no es una alteración. **Sin permiso para ver el historial** (403 `AccessDenied` al listar: falta `s3:ListBucketVersions`), la verificación responde 200 con `integro: false` y la comprobación contra `almacen` con `coincide: false`, `sinVerificar: true` y «no se pudo verificar» en el `detalle`; sale una alerta (log `error`, `motivo: "sin-permiso"`) y el registro `verificar` suma `sinVerificar` (documento, clave, versión y motivo de cada PDF). Si además la huella no coincide, la comprobación no lleva `sinVerificar`: hay una alteración vista. `sinVerificar` es opcional en la respuesta y solo aparece en `true`. Un almacén caído, o que rechaza la firma o la credencial (también 403, con otro código), sigue siendo un error, no una manipulación ni una falta de permiso; un almacén que no trae `versionesDe` da 503 `almacen-sin-historial`. **Despliegue**: la credencial de la API necesita `s3:ListBucketVersions` y `s3:GetObjectRetention` sobre el bucket de evidencias, como la del worker (`plataforma/archivos/SPEC.md`); sin la primera, ningún inventario con acta se puede dar por íntegro.
- **Las dos verificaciones leen los PDF igual** (T1-372; contrato 5.4.2, 9.6.7 y 34.3; ADR 0017; `src/aplicacion/lecturaDeLosPdf.ts`): la del inventario y la de la constatación de un reclamo (`POST /bienes/reclamos/:id/verificacion`). El acta de constatación funda el escudo del concesionario: borrada y vuelta a subir, aun con los mismos bytes, da `coincide: false` e `integro: false`, con los motivos del apartado anterior. Vale para el acta y para cada constancia de envío.
  - **En el reclamo**: el registro `verificar-constatacion` suma `historiales` y `sinVerificar`, solo si hay. Si la verificación falla después de ver algo, queda `verificar-constatacion-incompleta` (`reclamoId`, `historiales`, `alterados`, `sinVerificar`) y sale el error de la lectura. Las alertas del log llevan el reclamo, el documento y el motivo; **no** la clave, la versión ni el bucket, que quedan en la auditoría (Ley 25.326, art. 9). Las del inventario siguen llevando la clave y la versión, como desde T1-356.
  - **El registro del reclamo, terminada o no la verificación, entra en los 128 KiB de la auditoría** (`registroDeLaVerificacion.ts`): íntegra o no, se usa el primero que entre de: (1) el entero, con el tope de 600 entradas; (2) el entero, con menos entradas del historial de cada PDF, las más nuevas y su primera marca de borrado; (3) uno resumido, con una entrada por PDF en `archivos` (documento, clave, versión, `motivos`, `contraElRegistro` si no coincide con su registro encadenado, e `historial` si está manipulado; con `motivos` vacío y sin `contraElRegistro`, coincide), sin repetir las `comprobaciones` ni `historiales`. En el resumido las claves y las versiones se recortan más, hasta 60 bytes, solo si no entra de otra forma, y con muchos PDF puede no quedar ninguna entrada del historial de cada uno. Nunca se recorta qué documentos no coinciden ni por qué. Lo recortado queda en `recortado`: `entradasDelHistorial` y `comprobaciones`, cada una con `habia` y `guardadas`; cada PDF dice además sus `otrasEntradas`. La respuesta lleva siempre todas las comprobaciones. **El del inventario** (`verificar` y `verificar-incompleta`) pasa por lo mismo: con las 31 filas reescritas pasaba los 128 KiB y la verificación daba 422; si entra entero, es el de siempre, y solo suma `recortado` cuando ya se guardaban menos entradas que las que hay. Las comprobaciones que no son de un solo PDF (el contenido, un registro sin su fila) van siempre.
  - **Lo visto se registra aunque el resultado sea íntegro**, en las dos: una fila puede nombrar un PDF manipulado y volver a su valor mientras se leen los demás. La respuesta es la de la última foto de la base (`integro: true`, si está sana), con las alertas ya dadas, y el registro suma `historiales`, `sinVerificar` y `alterados` (el contenido que no era el registrado y que los `archivos` de esa foto no dicen).
  - **Una clave o una versión que el almacén no acepta** (`rechazoDelAlmacen.ts`) es un problema de ese PDF, nunca íntegro, con su alerta y su auditoría, y se sigue con los demás: `version-imposible` (más de 1024 bytes o con un segmento «.» o «..»: no se pide), `version-de-una-marca-de-borrado` (405) y `clave-rechazada` (400 por la clave); si tampoco deja listarla, además `historial-rechazado`. Un 400 con otro código no dice qué no aceptó: el PDF queda `sinVerificar`, `pedido-rechazado`, con el código en la alerta. Un objeto en almacenamiento en frío (403 `InvalidObjectState`) también queda `sinVerificar`, `archivo-en-frio`: hay que restaurarlo para leerlo. Es el único 403, además de `AccessDenied`, que es de un solo PDF: los de la credencial o la firma, y uno que no se conoce, cortan. Lo que dice el almacén vale recién cuando respondió el historial de la misma clave: si el listado también falla (una credencial vencida, otra región), o el 400 agotó los reintentos, es una falla de todo el almacén y corta.
  - **Un valor que la base admite y el programa no** (`infinity` o un año de seis cifras en una fecha, una secuencia que no es un entero seguro, un número de un `jsonb` que no entra en un `double`, un anidamiento sin fin, la empresa en blanco) no da un error y, si esa columna está en el registro encadenado, no coincide: también `cargada_en` del acta y `registrada_en` de cada comunicación, que las dos verificaciones comparan. Las de los datos del reclamo no se comparan con nada. Donde se muestra, una fecha así sale como la escribe PostgreSQL y la huella del contenido como «no se puede calcular».
  - **Un PDF que no se puede leer no corta la lectura de los demás**: si el almacén rechaza leer solo ese objeto (403 `AccessDenied`, motivo `sin-permiso-de-lectura`) o no encuentra una versión que listó al pedir su retención (404 `NoSuchVersion`, `historial-no-disponible`), su comprobación queda `sinVerificar`. Uno que no está (404) no coincide, `no-encontrado`: en COMPLIANCE no puede faltar. Eso se confirma solo si el listado de su clave respondió; sin permiso para listar, queda `sinVerificar` y el detalle dice las dos cosas. En los tres casos `integro` es `false`.
  - **Corta con un error** solo una falla de todo el almacén: la conexión, un 5xx, una credencial o una firma rechazada, el bucket que falta, un 400 que también da el listado, un 404 del listado con cualquier código (el endpoint equivocado, un proxy que contesta 404 a todo): sin alerta de alteración ni registro. Listar una clave que no existe da una lista vacía, no un 404; `NoSuchVersion` solo lo puede dar el pedido de la retención, que es el único de los dos que nombra una versión. Sin `s3:ListBucketVersions` no corta: responde 200 con todos los PDF `sinVerificar`, y de cada uno compara igual la huella.
  - **Un archivo sin la huella que pone el almacén al subir** (`archivo-sin-huella`) es una alteración: el detalle, la alerta y la auditoría dicen que puede haberse escrito por fuera. `leer` lo informa como `huella-no-coincide`; lo distingue `consultar`, que mira el que está encima de la clave.
  - **Cada documento se compara con su fila**: dos filas con la misma clave y versión son dos lecturas, cada una contra su huella.
  - **Un texto de la fila que no entra en la auditoría** (una clave, una versión o un id de más de 300 bytes) se recorta en la auditoría, el log y el detalle, y dice cuánto medía: si no, una clave de más de 128 KiB dejaba la alteración sin auditar.
  - **El almacén se lee siempre sin una transacción abierta**: si se carga un PDF mientras se verifica, se lee afuera y se saca otra foto de la base, hasta cinco veces; después queda `sinVerificar`, con el motivo `no-leido` en la alerta y en la auditoría.
  - **Sin cubrir**: la descarga (T1-381) compara con la fila y no mira el historial: un PDF con una marca de borrado encima se baja igual, y lo que lo detecta es la verificación. La del reclamo no cruza los registros encadenados con las filas, como sí la del inventario (T1-216): una comunicación o una confirmación borrada o desenganchada no se ve. La del reclamo no tiene tope por usuario, como sí la del inventario (T1-294), ni hay un máximo de comunicaciones por reclamo: sin nada alterado el registro va entero hasta unas 165 (medido: 170 con los nombres más cortos) y resumido hasta unas 490 (medido: 493); con más, la verificación da 422 `auditoria-fuera-de-limite`. Con algo que decir de cada PDF entra con menos (medido sobre el registro): unas 275 con todos los PDF manipulados, y unas 180 si además se reescribieron enteras todas las filas. Si la transacción que guarda el registro se confirma pero se pierde la respuesta del `COMMIT`, quedan dos registros de la misma verificación, el de la terminada y el de la incompleta: sobra uno y no se pierde evidencia. Un texto de más de 256 MB en una fila del reclamo da 500 (ya pasaba).
- **Lectura**: `GET /bienes/inventarios-iniciales/:id` con el contenido, su `registro`, el `acta` (o `null`) y las `comunicaciones`; el listado filtra el alcance (empresa y línea) en SQL y no trae el contenido.
- **Dónde está guardado cada PDF, y cómo se baja** (T1-381; contrato 5.4.2 y 9.6.7; Ley 25.326, arts. 4 y 9; `src/aplicacion/descargaDeLosPdf.ts` y `src/http/descargaDeLosPdf.ts`; vale para el inventario y para el reclamo): ninguna respuesta que lleve un PDF (`archivo` o `constanciaDeEnvio`), tampoco la de cargarlo, dice su clave, su versión ni el bucket, a ningún rol: lleva solo `huella` y `tamano`. El concesionario tampoco los ve porque ninguna pantalla los usa. Quedan en la fila, en el registro encadenado de la auditoría y en lo que audita la verificación.
  - El documento lo entrega la API con la sesión de siempre: `GET …/pdf` responde los bytes tal como se cargaron, `application/pdf`, con `content-disposition: attachment` y un nombre fijo por tipo de documento (sin datos de personas ni el id), `cache-control: no-store` y `x-content-type-options: nosniff`. Nadie necesita llegar al almacén. No hay `HEAD`: dejaría auditada una entrega que no hubo.
  - **Quién baja qué**, con el mismo alcance que la lectura (el inventario por empresa y línea, el reclamo además por ramal; si no, 404). El acta del inventario y el acta de constatación: el concesionario de la empresa del registro y la CNRT. Las constancias de envío: solo el concesionario de la empresa, como en sucesos, porque pueden nombrar a personas de cualquiera de los destinatarios; la CNRT ve en la lectura que la comunicación existe, con su fecha y su huella. El operador y el subcontratista leen el registro y no bajan ninguno, tampoco combinando roles (contrato 7.2.10.2). El 403 es el mismo si el documento no existe. El id de una comunicación vale solo dentro de su inventario o de su reclamo.
  - **El documento de los firmantes**, que T1-499 reservó y ninguna respuesta lleva, puede estar a la vista en el PDF del acta. La CNRT lo ve: es la prueba firmada, no se puede tapar sin cambiar su huella, la necesita para controlar (contrato 9.6.7), y la cesión a un organismo en ejercicio de sus funciones no pide consentimiento (Ley 25.326, art. 11 inc. 3 b, con el 5 inc. 2 b).
  - **Orden**: alcance, rol, lectura de la versión registrada, comparación de su huella con la de la fila (`leer` de `@crm/archivos` compara solo contra el metadato del almacén), auditoría y entrega. Si algo falla no sale ni un byte.
  - **Auditoría** (`descargar-pdf`, sobre el inventario o el reclamo): quién, qué documento, su id, su huella y «entregado por la API». Que el usuario lo recibió no se puede saber.
  - **Memoria**: el archivo se lee entero en memoria en cada pedido. Pesa hasta el tamaño máximo con que se cargó, `ARCHIVOS_TAMANO_MAXIMO_MB` (50 MiB por omisión). Todavía no hay un tope de descargas por usuario.
  - **Errores**, sin la clave, la versión ni el bucket, tampoco en el log, que dice qué documento fue: 502 `pdf-no-coincide` si lo que tiene el almacén no es lo que dice la fila (otra huella, o una clave que no es de este almacén); 502 `pdf-no-encontrado` si no está el archivo, su versión o el bucket (`leer` da el mismo 404 en los tres casos, así que no se dice que el PDF cambió); 502 `pdf-no-disponible` si no responde; 503 `almacen-no-configurado`.
- **El acta, para otro módulo** (T1-439; PBCG 2.1.1.1; contrato 5.4.1, 5.4.2 y 9.6.7; ADR 0009 §2): `leerActaDelInventarioInicial(conexion, { empresa, linea })` da `{ fechaDelActa, referenciaDelActa }` del inventario inicial congelado, o `null` si todavía no hay. Son las guardadas: la fecha como `AAAA-MM-DD` y la referencia sin los espacios de los bordes (`validarActa`). Lee con la conexión o la transacción de quien llama y no abre otra; si la lectura falla, da el error y nunca `null`. No autoriza ni filtra por usuario (lo hace quien llama) y no trae quién congeló ni el contenido. Encaja sin conversiones en el puerto `LeerActaDeBienes` de `@crm/red-ferroviaria/contratos`, con el que la red compara su acta antes de congelarse. No toma ningún candado: que las dos congelaciones no se crucen lo ordena el candado de la red, que bienes toma al congelar (T1-432).
- **Límite** (ADR 0017): contra la base sola, quien sea dueño de las tablas puede rehacer la cadena de la auditoría desde el registro; el ancla que el sistema no puede reescribir es lo que recibieron la CNRT, el Concedente y BCyL por medio fehaciente.

## Línea de base de los dos primeros años (REQ-BIE-007, T1-77)

- Contrato 9.6.7; técnico 26.2.6; anexo IV 5 (regla general); circular 5, consultas 121 a 125: durante los primeros 2 años desde la TdP solo se sanciona lo que modifique las condiciones relevadas en los inventarios de inicio. La línea de base rige desde el día del acta, inclusive, hasta el aniversario, exclusive (una TdP del 29 de febrero vence el 1 de marzo; interpretación, validar con el asesor).
- **Línea de base de un bien** (`lineaDeBaseDelBien`, `GET /bienes/inventario/:id/linea-de-base?fecha=`): el estado del bien en el inventario inicial congelado (con su existencia) y el de la versión del maestro que regía al terminar la fecha (por omisión, hoy en la Argentina). `deterioro` solo si el actual es peor; un bien que ya faltaba al inicio no puede estar peor; sin el estado de uno de los dos lados, `comparable: false` y sin deterioro. Se autoriza por el bien (404 si es de otro alcance) y devuelve solo su entrada del inventario.
- **Reclamos de la AC** (`registrarReclamo`, `POST /bienes/reclamos` con `{ bienId, fecha, referencia, descripcion, estadoConstatado? }`): fecha no futura, la nota o el acta de la AC, qué reclama y, si la AC lo dice, el estado en que constató el bien, de la escala (422 `reclamo-invalido`). Cada reclamo vuelve con `evaluacion`, calculada al leer con el peor entre el estado constatado por la AC y el del maestro al terminar el día del reclamo (el maestro lo carga el concesionario, que es quien se beneficia del escudo; sin constatación, el `detalle` lo dice): `no_sancionable` (dentro de los 2 años, sin deterioro y con el estado constatado por la AC en el acta de constatación adjunta y confirmada por otra persona, T1-175: `noSancionable: true` y la cita del 9.6.7), `pendiente_de_constatacion` (dentro de los 2 años y sin deterioro según el maestro, pero sin estado constatado por la AC: el escudo no se da con lo que carga el concesionario; `noSancionable: false`, con la cita; opción A de la revisión de la PR #173), `deterioro_respecto_del_inicio` (con la cita; el que cargó el concesionario en el maestro no espera la constatación), `fuera_de_la_linea_de_base` (antes de la TdP o pasados los 2 años: régimen general) o `sin_linea_de_base` (el bien no está en un inventario inicial congelado o falta el estado para comparar: lo mira una persona).
- **Autorización del reclamo**: lleva la empresa, la línea y el ramal de su bien. El alta toma la empresa del usuario, que tiene que ser la del bien, y exige escribir sobre el bien (404). Leer o editar por id carga el reclamo y llama `exigir` sobre su ubicación (404). La edición lo busca con la empresa del usuario antes de tomar la fila (T1-307): un usuario de otra empresa, como un contratista, recibe 404 sin esperar el candado, y uno de la empresa sin permiso, 403; después vuelve a autorizar sobre la fila bloqueada. La edición (`PATCH /bienes/reclamos/:id` con `version`; 409 si cambió) nunca cambia la empresa ni la fecha, la referencia o el estado constatado, que son datos de la AC y deciden la calificación (422 `reclamo-inmutable`; se carga otro reclamo), ni el bien de un reclamo con estado constatado (la constatación es de ese bien y el bien elige la línea de base; también 422 `reclamo-inmutable`). La base lo rechaza también con un trigger (`reclamo_datos_de_la_ac_inmutables`). En un reclamo sin constatación, otro `bienId` exige escribir sobre el bien nuevo, de la misma empresa, y mueve el reclamo a su línea y su ramal, que también pasan por `exigir`. El listado filtra el alcance en SQL sobre el reclamo y por `bienId`, `linea` y `ramal`.
- **Constatación de la AC con el acta adjunta** (T1-175; ADR 0017, A + D; `constatacionDelReclamo.ts`): el escudo del 9.6.7 (`no_sancionable`) no queda en manos de quien se beneficia de él (concesionario, subcontratista u operador: los únicos que escriben; `cnrt` es de solo lectura). El `estadoConstatado` del alta es lo que declara quien carga el reclamo: sin acta no da el escudo (el reclamo queda `pendiente_de_constatacion`) y solo cuenta para marcar un deterioro, contra quien lo declara. Con el acta adjunta sigue contando para el deterioro: califica el peor entre el estado del acta y el declarado en el alta, porque un acta que carga el concesionario y confirma un colega no borra un deterioro ya declarado (revisión de la PR #248). El escudo pide:
  - **El acta adjunta con su huella** (`POST /bienes/reclamos/:id/constatacion` con `{ estadoConstatado, constatadaPor: { nombre, cargo }, fechaDeConstatacion, archivo: { tipo, contenido } }`): el PDF del acta (o el acuse) de constatación va al almacén (`subir`, SHA-256, COMPLIANCE) en el mismo paso que el estado que figura en ella (sin él, 422 `constatacion-incompleta`; después no se carga) y la constancia de quién constató según el acta (nombre y cargo en la AC, fecha de la constatación), con quién la cargó y cuándo, aparte de quién cargó el reclamo. Nada se llama «firma». La huella del PDF no se repite entre los reclamos de la misma empresa: se compara la calculada sobre lo recibido antes de subirlo (409; en la base, el trigger `huella_del_acta_unica_por_empresa`, con un candado por empresa y huella). En otra empresa la misma huella se acepta: global, otra empresa podría bloquear el escudo y el 409 le confirmaría que el PDF existe (revisión de la PR #248). Una sola por reclamo: un segundo intento, cambiarla (`PATCH …/constatacion`) o borrarla (`DELETE …/constatacion`) es 422 `reclamo-inmutable`; con el acta, el reclamo tampoco cambia de bien.
  - **La fecha del acta** (contrato 9.6.7 y 5.4.2; anexo IV 7; T1-253 y T1-318): no es anterior a la fecha del reclamo ni a la del Acta de TdP que rige para el bien: la **más tardía** entre la de la **línea del reclamo** (el inventario inicial congelado de su empresa y su línea, `fechaDeLaTdpDeLaLinea`), esté o no el bien en el contenido de ese inventario, y la `fechaDelActa` de su **línea de base** (el inventario inicial que lo contiene, `evaluacion.fechaDelActa`); con una sola, esa; sin ninguna, solo el reclamo (`tdpQueRige`). La constatación es de un estado posterior a la toma de posesión: un bien dado de alta después del congelamiento también se recibió con la TdP de su línea, y uno que pasó a otra línea (sin TdP o con una anterior) se recibió igual con la de su línea de base, así que nunca se acepta un acta anterior a una TdP que aplique al bien (revisión de la PR #404, decisión por delegación del 2026-12-21, `plan/decisiones.md`). El costo: si el bien pasa a una línea con TdP posterior, se rechaza un acta que valía contra la línea de base (validar con el asesor). Si falla, 422 `constatacion-incompleta` con la falta en `fechaDeConstatacion`, que nombra el límite más tardío (el Acta de TdP que rige y su fecha, solo si hay una) y no sube nada. Se comprueba dos veces: antes de tomar los candados y otra con la fila del reclamo tomada, por si mientras tanto cambió el bien (y con él la línea y la línea de base, que se leen después del candado en la misma transacción) o se congeló el inventario inicial de la línea. Solo cambia contra qué fecha se mide el acta: la calificación del escudo (`evaluacion`) sigue usando la línea de base del bien, que necesita su estado inicial, y la respuesta del reclamo no agrega la fecha de la TdP de la línea.
    - Un congelamiento en curso no se cruza con esta comprobación (T1-369): con la fila tomada se pide el candado de las constataciones de la empresa y el reclamo se vuelve a leer. Si la espera pasa del tope, 409 `reclamo-ocupado`. Un acta que ya estaba adjunta cuando se congela una TdP posterior queda marcada.
  - **La confirmación de otra persona** (`POST /bienes/reclamos/:id/constatacion/confirmacion`): en un paso propio, una persona distinta de quien cargó el acta (si es la misma, 403 `separacion-de-funciones` y no cambia nada; la base también lo rechaza con el trigger `confirmacion_de_otra_persona`). Guarda quién confirmó y cuándo. Hasta entonces, `pendiente_de_constatacion` aunque tenga el acta.
  - **Antes de subir nada**, en los tres pasos con archivo o sin él: el reclamo se busca con la empresa del usuario (nunca la del cuerpo) y se llama `exigir(usuario, "escribir", …)` con su empresa, línea y ramal (404 si es de otra empresa o de otro alcance; `cnrt`, 403); solo PDF (415) hasta `tamanoMaximoDeArchivo` (413).
  - **La fila del reclamo, con tope de espera** (T1-252, T1-307): adjuntar el acta, comunicar su huella, confirmarla y editar el reclamo (`PATCH /bienes/reclamos/:id`) autorizan primero sin candado (el reclamo con la empresa del usuario y `exigir`: 404 o 403 sin esperar a nadie, así la demora no dice si existe un reclamo de otra empresa) y recién después toman la fila del reclamo (`FOR UPDATE`) y vuelven a autorizar sobre la fila tomada (el reclamo pudo cambiar de ramal mientras se esperaba) antes de comprobar la `version`, el acta adjunta o la confirmación. Quien espera la fila del reclamo o el candado de la huella más de `ESPERA_DEL_CANDADO_MS` (5 s; `plazosDeLasCargas.esperaDelCandadoMs`) recibe 409 `reclamo-ocupado` sin cambiar ni subir nada, y vuelve a intentar. Como el plazo de la subida (`PLAZO_DE_SUBIDA_MS`, 15 s) es mayor, con el almacén lento un segundo pedido al mismo reclamo puede recibir ese 409 aunque el primero termine bien (aceptado por delegación el 2026-12-15, `plan/decisiones.md`). En la edición y la confirmación el tope vale para tomar la fila y, en la edición, también para esperar un congelamiento (T1-369); en las dos rutas que suben un PDF, para toda su transacción.
  - **La cabeza de la auditoría, con el mismo tope** (T1-363): en las dos rutas que suben un PDF, el paso se encadena con el PDF ya subido, y `auditar` espera la cabeza de la cadena, que es una sola para todo el sistema. Si esa espera pasa de `esperaDelCandadoMs`, responde **503 `auditoria-ocupada`** con `Retry-After` (los segundos que esperó), y no el 409 `reclamo-ocupado`: el reclamo no lo tiene otro pedido. No se guarda el registro y lo subido queda auditado como intento rechazado. Esa auditoría del intento espera la cabeza sin tope, como toda escritura auditada fuera de estas dos transacciones: la respuesta sale cuando el intento quedó registrado. Un `55P03` de cualquier otro candado es un error interno (500).
  - **El intento rechazado** (T1-252, T1-363; ADR 0015 y 0017): si el pedido falla después de subir, lo subido queda en COMPLIANCE y se audita `rechazar-constatacion-del-reclamo` o `rechazar-comunicacion-de-la-constatacion`, con el código del error y `archivos`. En cada archivo, `huella` es la que devolvió el almacén, la del objeto retenido; si el almacén devolvió otra cosa que lo mandado (502 `huella-del-almacen-no-coincide`), va aparte `huellaEnviada`, la calculada sobre lo recibido. En una subida sin confirmar (`version: null`, `sinConfirmar: true`) el almacén no devolvió nada: `huella` es la calculada. Los registros anteriores a T1-363 llevan en `huella` la calculada, también con `huella-del-almacen-no-coincide`.
  - **No se audita como rechazado lo que se guardó** (T1-363): el error puede llegar con el `COMMIT` ya confirmado (se cortó la conexión y se perdió la respuesta). Antes de auditar el intento se mira, con la conexión raíz, si el acta o la comunicación de ese pedido quedó guardada; si se llegó a mandar el `COMMIT`, se espera antes la fila del reclamo (hasta `esperaDelCandadoMs`), que la transacción cortada tiene tomada hasta terminar. Si quedó guardada, no se audita un rechazo y el pedido responde **201 con lo guardado**, como si la respuesta no se hubiera perdido. Si no quedó, se audita y se responde el error, como antes. Si no se pudo mirar, el intento se audita con `resultadoIncierto: true` y se responde el error original: el rechazo no es seguro y quien concilia busca el acta por su id (`constatacionId` o `comunicacionId`).
  - **D**: la carga, la confirmación y cada comunicación fehaciente de la huella del acta (`POST /bienes/reclamos/:id/constatacion/comunicaciones`, contrato 34.3, con la constancia de envío en PDF) se encadenan en la auditoría (`adjuntar-constatacion`, `confirmar-constatacion`, `comunicar-huella-de-la-constatacion`) y guardan la secuencia y la huella del registro. `POST /bienes/reclamos/:id/verificacion` lee los PDF con `almacen.leer` y compara el acta, la confirmación y las comunicaciones con los registros encadenados (`comprobarRegistro`, T1-182); dice qué comprobó y contra qué, y deja el resultado en la auditoría (`verificar-constatacion`). De cada PDF mira también el historial de su clave, como la del inventario (T1-372).
  - La `evaluacion` dice en qué se apoya la constatación (`constatacion.apoyo`: `sin_acta`, `acta_sin_confirmar` o `acta_confirmada`, con la huella) y no afirma una constatación que el sistema no comprobó: quién constató lo verifica una persona mirando el PDF. Los reclamos cargados antes de T1-175 no tienen acta: quedan pendientes (la migración `0010-constatacion-del-reclamo.sql` no inventa actas).
- **Pendientes**: la clase de vía recibida (anexo III del PET) es la línea de base de las vías y todavía no está en el maestro; el escudo del 9.6.7 lo aprueba una persona (`requiere_humano`).

## Textos que la auditoría no copia

T1-499; REQ-PLA-003 y REQ-PLA-011; Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6. La cadena de auditoría no se corrige ni se borra y sale entera en la exportación completa del final de la concesión, también sin los reservados. Por eso un texto que nombra a una persona, o que puede nombrarla, no se copia ahí:

- Va a `bienes.textos_de_la_auditoria` (migración 0021), en la misma transacción que el cambio. En la auditoría el campo dice «[reservado]» y `textosGuardados`, dentro de `antes` y de `despues`, lleva su lugar y el id de la fila: `[{ "campo": "contratosYGravamenes[0].referencia", "id": "tau_…" }]`, nunca el valor ni su huella. La fila guarda el campo sin el número de la lista (`contratosYGravamenes[].referencia`), y si el recurso ya tiene ese campo con el mismo texto se usa su id en lugar de guardar otra.
- Al editar, `antes` lleva el id de lo que decía: si el registro se cargó antes de la 0021, esa fila se crea con la edición. Lo que ya estaba en la auditoría no se toca.
- El caso de uso es `auditarSinTextos` (`src/aplicacion/textosDeLaAuditoria.ts`) y los campos de cada registro están en `RESERVADOS_EN_LA_AUDITORIA` (`src/dominio/textosEnLaAuditoria.ts`). Un texto que la base no puede guardar da 422 `validacion`.

| Registro | A la tabla | En claro, con la ayuda que pide no escribir datos de personas |
| --- | --- | --- |
| Relevamiento | `responsable`, `estadoJuridico`, `contratosYGravamenes[].descripcion` y `.referencia` | `estadoFisico` |
| Observación | `fotos[].autor`, `fotos[].nombre` | `texto`, `datoDelAnexo` |
| Ocupación | `detalle` | |
| Lectura de la identidad de un ocupante | `motivo` (también el del cierre del informe conjunto) | |
| Acta del inventario | el `documento` del representante (`constancias[].documento`) | nombre, cargo y parte que representa; `referenciaDelActa` |
| Reclamo de la AC | `descripcion` | `referencia` |
| Constatación | | nombre y cargo de quien constató |
| Bien | | `descripcion`, referencia del acto de afectación |
| Importación de anexos | `archivo` | `contenido`: el texto de las filas que quedan en el informe y el de cada bien (`origen_texto`), transcripción de los anexos 1 a 3 del PBCP, que son públicos |
| Cierre de un PDF del acta | `motivo`, `motivoDeLaRespuesta` | |
| Cierre de fotos | `motivo`, `motivoDelRechazo` y `motivoDelRetiro` (T1-536; antes, en claro). El nombre de cada archivo figura «[reservado]» y está en la fila de la foto | |

- **Documento del representante**: `documento` es optativo en cada constancia. El acta y su registro encadenado llevan las mismas constancias, con `documentoId` si se cargó, así que la verificación las compara como antes. Las actas anteriores a T1-499 quedan como se cargaron.
- **Nombre y cargo** de quien firma o constata: 422 si llevan un correo o un dato anunciado, o si el nombre lleva seis cifras o más. Se detectan «DNI», «CUIL», «CUIT», «tel.», «teléfono» o «celular» seguidos de una cifra; «documento», «doc.», «pasaporte», «L.E.», «L.C.» o «libreta» cívica o de enrolamiento seguidos de seis cifras o más. En el nombre las seis cifras se cuentan con lo que sea en el medio; en el cargo, con cualquier separador que no sea una letra ni la barra («documento 12/2027» pasa). Valen con puntos entre las letras, en plural y con «N.º», «N°», «nro.» o «número» en el medio. El CUIT de una empresa en el cargo también se rechaza, y el mensaje lo dice. Es una red para el error común, no una garantía: en el cargo pasa un número sin anunciar, porque puede ser el de una escritura o un poder, y no se detecta un domicilio ni un dato escrito de otra forma.
- **Importación de anexos**: el nombre del archivo se guarda una vez, por la auditoría de la importación. La del alta de cada bien lleva `importacionId` y «[reservado]» en `origen.origen_archivo`. La respuesta de la importación lo sigue mostrando a quien importa.
- **Los eventos** tampoco llevan los textos de la tabla: los de relevamiento, ocupación y observación, versión 2, salen sin el campo; los de reclamo y `bienes.anexo-importado` siguen en la versión 1, con `descripcion` y `archivo` siempre «[reservado]».
- **Límites**: la tabla no está encadenada (su fila no se puede cambiar ni borrar, pero la cadena no lo detectaría si alguien con la dueña de la base lo hiciera); lo auditado y los eventos publicados antes de la 0021 quedan como estaban.

Para reconstruir una edición, con el rol que lee la base:

```sql
select r.secuencia, lado.nombre as lado, g ->> 'campo' as campo, t.texto
from auditoria.registro r
cross join lateral (values ('antes', r.antes), ('despues', r.despues)) lado(nombre, datos)
cross join lateral jsonb_array_elements(lado.datos -> 'textosGuardados') g
join bienes.textos_de_la_auditoria t on t.id = g ->> 'id'
where r.recurso = 'bienes.relevamiento/<id>'
order by r.secuencia, lado, campo;
```

## Autorización

- El alta toma la empresa del usuario autenticado (un `empresaId` en el cuerpo se descarta) y exige `exigir(usuario, "escribir", { tipo, empresa, linea, ramal? })`: una línea o un ramal fuera de su alcance dan 404. Un bien por línea no tiene ramal: quien está restringido a algunos ramales no lo da de alta ni lo ve (misma semántica que `exigir`).
- Leer o editar por id carga el bien y llama `exigir` antes de tocarlo (404 si es de otra empresa, línea o ramal). La lectura a una fecha también exige la ubicación de esa versión.
- En una edición la empresa no cambia nunca (la base lo rechaza; un `empresaId` en el cuerpo se descarta); si cambian la línea o el ramal, también se exige escribir en la ubicación nueva. Con una `version` vieja, 409.
- Los listados filtran en SQL con `filtroDeAlcance` (`condicionDeAlcance` de `@crm/db`) sobre la empresa, la línea y el ramal de cada versión.
- Un relevamiento o una ocupación se autorizan a través de su bien (empresa, línea y ramal actuales): leer o editar por id carga el registro y su bien y llama `exigir` antes de tocarlo (404 si es de otro alcance); una ocupación, además, por su propia línea y ramal. El alta toma la empresa del usuario, que tiene que ser la del bien (si no, 404 como fuera del alcance). El listado de relevamientos filtra el alcance sobre la versión vigente del bien; el de ocupaciones, sobre la ocupación y sobre su bien.
- El cierre manual de las fotos perdidas (pedirlo, responderlo, retirarlo y consultarlo) es solo del rol `concesionario` (403 para los demás, también el subcontratista y el operador, que sí escriben en bienes), sobre las fotos de su empresa y a través del bien actual de cada una (404). Un pedido se ve y se responde solo con alcance sobre los bienes de todas sus fotos; los dos listados lo filtran en SQL.
- El cierre manual de un PDF del acta (pedirlo, responderlo, retirarlo y consultarlo) es solo del rol `concesionario` (403), de su empresa y con alcance sobre la línea entera (404). Los tres listados lo filtran en SQL.
- El pedido de congelar el inventario inicial (pedirlo, confirmarlo, rechazarlo, retirarlo y consultarlo) es solo del rol `concesionario` (403), de su empresa y con alcance sobre la línea entera: con un alcance restringido a algunos ramales, 404. El listado lo filtra en SQL.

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
| `GET /bienes/observaciones` | leer `bienes.observacion` | Observaciones filtradas por el alcance en SQL (a través del bien) y por `bienId`, `linea` y `ramal`, paginadas por id |
| `POST /bienes/observaciones` | escribir `bienes.observacion` | Alta de una observación de un bien transferido con texto, dato del anexo y fotos (201 con `location`); 404 o 422 (también si el informe de la línea está cerrado) |
| `GET /bienes/observaciones/:id` | leer `bienes.observacion` | Una observación con sus fotos; 404 si su bien es de otro alcance |
| `POST /bienes/observaciones/:id/fotos` | escribir `bienes.observacion` | Suma fotos con su archivo; 404, 413, 422, 502 (quedó pendiente) o 503 (sin almacén) |
| `GET /bienes/fotos-sin-conciliar` | leer `bienes.observacion` | Solo el concesionario: las fotos pendientes que la conciliación ya no resuelve sola, por `linea` y `bienId`, paginadas por id |
| `GET /bienes/cierres-de-fotos` | leer `bienes.observacion` | Solo el concesionario: los pedidos de cierre de fotos perdidas o que no se pueden asentar, por `estado` y `linea`, o con `porResponder=true` los abiertos que pidió otra persona; paginados por id |
| `GET /bienes/fotos-guardadas-perdidas` | leer `bienes.observacion` | Solo el concesionario: las fotos guardadas que ya no están en el almacén o no tienen la retención, por `linea`, paginadas por id |
| `POST /bienes/cierres-de-fotos` | escribir `bienes.observacion` | Pide el cierre con `{ motivo, fotos }` (201 con `location`); 403, 404, 409, 422 o 503 (almacén sin comprobar) |
| `GET /bienes/cierres-de-fotos/:id` | leer `bienes.observacion` | Un pedido con su motivo y sus fotos; 403 o 404 |
| `POST /bienes/cierres-de-fotos/:id/confirmacion` | escribir `bienes.observacion` | Lo confirma otra persona y las fotos quedan `fallida`; 403, 404, 409, 422 o 503 |
| `POST /bienes/cierres-de-fotos/:id/rechazo` | escribir `bienes.observacion` | Lo rechaza otra persona con `{ motivo }`; 403, 404, 409 o 422 |
| `POST /bienes/cierres-de-fotos/:id/retiro` | escribir `bienes.observacion` | Lo retira quien lo pidió, abierto, con `{ motivo }`; 403, 404, 409 o 422 |
| `GET /bienes/informes-conjuntos` | leer `bienes.informe-conjunto` | Informes cerrados (sin contenido) filtrados por el alcance en SQL y por `linea`, paginados por id |
| `POST /bienes/informes-conjuntos` | rol `datos_reservados`, escribir `bienes.informe-conjunto` | Cierra el informe de una línea con `{ linea, motivo }` (201 con el documento y `location`); 403 sin el rol, 404 fuera de alcance, 409 si ya está cerrado, 422 con bienes no relevados |
| `GET /bienes/informes-conjuntos/:id` | leer `bienes.informe-conjunto` | El informe cerrado, sin la identidad de los ocupantes; 404 si es de otra empresa o línea |
| `POST /bienes/informes-conjuntos/:id/documento` | rol `datos_reservados`, leer `bienes.informe-conjunto` | El documento para el Concedente con la identidad de los ocupantes, leída por T1-88 con `{ motivo }`; 403, 404 o 422 |
| `GET /bienes/inventarios-iniciales` | leer `bienes.inventario-inicial` | Inventarios iniciales congelados (sin contenido) filtrados por el alcance en SQL y por `linea`, paginados por id |
| `GET /bienes/inventarios-iniciales/:id` | leer `bienes.inventario-inicial` | El inventario congelado con su contenido, su registro encadenado, el acta y las comunicaciones de su huella; 404 si es de otra empresa o línea |
| `POST /bienes/inventarios-iniciales/:id/verificacion` | leer `bienes.inventario-inicial` | Recalcula la huella y la compara con la guardada, el almacén (la huella y el historial de cada PDF) y los registros encadenados en la auditoría; dice qué comprobó y contra qué; deja el resultado en la auditoría |
| `POST /bienes/inventarios-iniciales/:id/acta` | escribir `bienes.inventario-inicial` | Carga el PDF del acta firmada fuera del sistema y la constancia de quién firmó según el acta (201); 403, 404, 409, 413, 415, 422, 502 o 503 |
| `POST /bienes/inventarios-iniciales/:id/comunicaciones` | escribir `bienes.inventario-inicial` | Registra la comunicación fehaciente de la huella con su constancia de envío en PDF (201); 403, 404, 409, 413, 415, 422 (también `tope-de-comunicaciones`), 502 o 503 |
| `GET /bienes/inventarios-iniciales/:id/acta/pdf` | leer `bienes.inventario-inicial`; solo concesionario de la empresa y CNRT | El PDF del acta firmada, entregado por la API (T1-381); 403, 404, 502 o 503 |
| `GET /bienes/inventarios-iniciales/:id/comunicaciones/:comunicacionId/pdf` | leer `bienes.inventario-inicial`; solo concesionario de la empresa | El PDF de la constancia de envío de esa comunicación (T1-381); 403, 404, 502 o 503 |
| `GET /bienes/pedidos-de-congelamiento` | leer `bienes.inventario-inicial` | Pedidos de congelar el inventario inicial, filtrados por el alcance en SQL y por `linea`, `estado` y `porResponder` (abiertos y de otra persona), paginados por id; 403 si no es concesionario |
| `POST /bienes/pedidos-de-congelamiento` | escribir `bienes.inventario-inicial` | Pide congelar el inventario inicial de una línea con `{ linea, fechaDelActa, referenciaDelActa }` (201 con `location`); no congela nada; 403, 404, 409, 422 o 503 (sin la lectura del acta de la red) |
| `GET /bienes/pedidos-de-congelamiento/:id` | leer `bienes.inventario-inicial` | El pedido y, si está abierto, lo que se congelaría con su huella; 403 o 404 |
| `POST /bienes/pedidos-de-congelamiento/:id/confirmacion` | escribir `bienes.inventario-inicial` | Lo confirma otra persona y congela, sin vuelta atrás; dice qué constataciones quedaron anteriores a la TdP (T1-369); 403, 404, 409 (también `pedido-sin-valor-al-azar`) o 503 (sin la lectura del acta de la red) |
| `POST /bienes/pedidos-de-congelamiento/:id/rechazo` | escribir `bienes.inventario-inicial` | Lo rechaza otra persona con `{ motivo }`; 403, 404, 409 o 422 |
| `POST /bienes/pedidos-de-congelamiento/:id/retiro` | escribir `bienes.inventario-inicial` | Lo retira quien lo pidió con `{ motivo }`; 403, 404, 409 o 422 |
| `GET /bienes/pdfs-sin-conciliar` | leer `bienes.inventario-inicial` | Solo el concesionario: los PDF del acta y de las comunicaciones que la conciliación ya no resuelve sola, por `linea`, paginados por id |
| `GET /bienes/pdfs-asentados-perdidos` | leer `bienes.inventario-inicial` | Solo el concesionario: los PDF asentados que ya no están en el almacén o no tienen la retención, por `linea`, paginados por id |
| `GET /bienes/cierres-de-pdf` | leer `bienes.inventario-inicial` | Solo el concesionario: los pedidos de cierre, por `estado` y `linea`, o con `porResponder=true` los abiertos que pidió otra persona; paginados por id |
| `POST /bienes/cierres-de-pdf` | escribir `bienes.inventario-inicial` | Pide cerrar un PDF pendiente con `{ motivo, intencionId }` (201 con `location`); 403, 404, 409, 422 o 503 (almacén sin comprobar) |
| `GET /bienes/cierres-de-pdf/:id` | leer `bienes.inventario-inicial` | Un pedido con su motivo, lo que se encontró y los asentados salteados; 403 o 404 |
| `POST /bienes/cierres-de-pdf/:id/confirmacion` | escribir `bienes.inventario-inicial` | Lo confirma otra persona y el PDF queda como dice `quedaria`; 403, 404, 409, 422 o 503 |
| `POST /bienes/cierres-de-pdf/:id/rechazo` | escribir `bienes.inventario-inicial` | Lo rechaza otra persona con `{ motivo }`; 403, 404, 409 o 422 |
| `POST /bienes/cierres-de-pdf/:id/retiro` | escribir `bienes.inventario-inicial` | Lo retira quien lo pidió, abierto, con `{ motivo }`; 403, 404, 409 o 422 |
| `GET /bienes/inventario/:id/linea-de-base` | leer `bienes.bien` | Estado inicial y estado a una `fecha` de un bien, con el deterioro respecto del inicio (REQ-BIE-007); 404 o 422 |
| `GET /bienes/reclamos` | leer `bienes.reclamo` | Reclamos de la AC con su calificación, filtrados por el alcance en SQL y por `bienId`, `linea` y `ramal`, paginados por id |
| `POST /bienes/reclamos` | escribir `bienes.reclamo` | Alta de un reclamo de la AC sobre un bien (201 con `location`); 404, 409 (se está congelando un inventario inicial, T1-369) o 422 |
| `GET /bienes/reclamos/:id` | leer `bienes.reclamo` | Un reclamo con su calificación; 404 si es de otro alcance |
| `PATCH /bienes/reclamos/:id` | escribir `bienes.reclamo` | Cambio con `version`; otro bien tiene que estar en el alcance; 404, 409 o 422 |
| `POST /bienes/reclamos/:id/constatacion` | escribir `bienes.reclamo` | Adjunta el acta de constatación de la AC con el estado que figura en ella y quién constató según el acta (201 con el reclamo); 403, 404, 409, 413, 415, 422, 502 o 503 |
| `PATCH` y `DELETE /bienes/reclamos/:id/constatacion` | escribir `bienes.reclamo` | El acta no se cambia ni se borra: 422 `reclamo-inmutable` (403 o 404 antes) |
| `POST /bienes/reclamos/:id/constatacion/confirmacion` | escribir `bienes.reclamo` | Confirma el escudo una persona distinta de quien cargó el acta (201 con el reclamo); 403, 404 o 422 |
| `POST /bienes/reclamos/:id/constatacion/comunicaciones` | escribir `bienes.reclamo` | Registra la comunicación fehaciente de la huella del acta con su constancia de envío en PDF (201); 403, 404, 413, 415, 422, 502 o 503 |
| `GET /bienes/reclamos/:id/constatacion/pdf` | leer `bienes.reclamo`; solo concesionario de la empresa y CNRT | El PDF del acta de constatación, entregado por la API (T1-381); 403, 404, 502 o 503 |
| `GET /bienes/reclamos/:id/constatacion/comunicaciones/:comunicacionId/pdf` | leer `bienes.reclamo`; solo concesionario de la empresa | El PDF de la constancia de envío de esa comunicación (T1-381); 403, 404, 502 o 503 |
| `POST /bienes/reclamos/:id/verificacion` | leer `bienes.reclamo` | Lee los PDF del almacén y compara el acta, la confirmación y las comunicaciones con los registros encadenados en la auditoría; mira también el historial de la clave de cada PDF, y uno que el almacén no deja ver queda `sinVerificar` (T1-372); el detalle no nombra la clave ni la versión del almacén, que quedan en `archivos` del registro `verificar-constatacion` (T1-356); 404 si es de otro alcance |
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
- `bienes.informes_conjuntos` (migración `0005-informe-conjunto-y-observaciones.sql`): uno por empresa y línea (`un_informe_por_linea`), con `empresa_id` y `linea` e índice por las dos (no tiene ramal: es de la línea entera), el contenido como se cerró (JSON, sin la identidad de los ocupantes), cuántos bienes y cuántos en discrepancia, quién y cuándo.
- `bienes.bienes_de_informe_conjunto` (migración `0007-bienes-de-informe-conjunto.sql`, T1-133): cada bien de un informe cerrado con su `empresa_id` (claves foráneas compuestas al informe y al bien), la `linea` y la `clase` que tenía al cierre. No cambia ni se borra; la migración la completa con los informes ya cerrados.
- `bienes.observaciones`: con `empresa_id` y clave foránea compuesta al bien, como el relevamiento; texto, `anexo_campo`, `anexo_valor` y `pide_desafectacion`. `bienes.fotos_de_observacion`: con `empresa_id` y clave foránea compuesta a la observación, la huella (`^[0-9a-f]{64}$`, única por observación), el nombre, el autor, la hora de captura y el orden de carga. Desde `0008-archivo-de-las-fotos.sql` (T1-135), también el archivo: `archivo_clave` (única), `archivo_version`, `tipo`, `tamano` y `estado` (`pendiente`, `guardada` o `fallida`). Una foto nace `pendiente`, con su archivo y sin versión, y sus únicos cambios son pasar a `guardada` con la versión o a `fallida` sin versión (triggers `foto_nace_pendiente` y `foto_se_guarda`); la huella es única por observación salvo entre las `fallida` (índice único parcial `una_foto_por_huella`); las de antes de T1-135 quedan `guardada` sin archivo.
- En las tres, la base rechaza `DELETE`, `TRUNCATE` y todo `UPDATE` (`bienes.constancia_inmutable()`); `crm_app` solo tiene `select` e `insert`.
- `versiones_bien.estado` (migración `0006-inventario-inicial-y-linea-de-base.sql`): el estado de la versión, de la escala o nulo.
- `bienes.inventarios_iniciales`: uno por empresa y línea (`un_inventario_inicial_por_linea`) y por informe conjunto, con `empresa_id` y `linea` e índice por las dos (es de la línea entera), el informe conjunto del que sale, la fecha y la referencia del acta, el contenido (JSON), su huella (`^[0-9a-f]{64}$`), cuántos bienes y cuántos en discrepancia, quién y cuándo, y desde `0009-acta-del-inventario-inicial.sql` (T1-167) la secuencia y la huella del registro de la auditoría del congelamiento (las dos o ninguna); la columna `firmas` de T1-77 se quitó.
- `bienes.pedidos_de_congelamiento` (migración `0019-pedidos-de-congelamiento-del-inventario.sql`, T1-476): `empresa_id` y `linea` con índice, el informe conjunto, la fecha y la referencia del acta, la huella, quién y cuándo lo pidió, `estado` (`abierto`, `confirmado`, `rechazado`, `retirado` o `sin_efecto`), quién y cuándo respondió, el motivo (reservado) y `inventario_id`. Desde `0025-valor-al-azar-del-inventario.sql` (T1-564), `sal` (reservado; `^[0-9a-f]{64}$`), el valor al azar de la huella: no cambia más, ni se le pone a un pedido de antes, que lo tiene nulo; el inventario lleva adentro el mismo. Uno abierto por empresa y línea (`un_pedido_de_congelamiento_abierto`). Nace abierto y de una línea sin congelar; su único cambio, una vez, es cómo termina, y lo pedido no cambia. La base exige que confirme o rechace otra persona, que retire la misma y que se confirme con el inventario que congeló quien confirma. No se borra; `crm_app` tiene `select`, `insert` y `update`.
- `bienes.inventarios_iniciales` suma en la misma migración `pedido_id` y `pedido_por` (los dos o ninguno): con pedido, la base exige que esté abierto, que sea de esa persona, que coincidan el informe, el acta y la huella, y que congele otra. Al terminar la transacción que congela, el pedido que nombra el inventario tiene que estar confirmado con ese inventario, y no puede quedar abierto ningún pedido de la línea que esa transacción vea (`sin_pedido_colgado`). La base no toma candados: con dos transacciones a la vez, solo por SQL, puede quedar un pedido abierto en una línea congelada. En la aplicación lo evita el candado. Ese pedido no congela nada y se termina: se rechaza o se retira. Desde la migración `0020-congelar-exige-el-pedido.sql` (T1-478) el pedido es obligatorio: `congela_con_pedido`, un `check` `not valid`, rechaza todo inventario nuevo sin él, también como `crm_app` o como la dueña de la base. Los congelados antes en un solo paso quedan con los dos nulos y siguen valiendo; el `check` también miraría un `UPDATE` de esas filas, pero la base no deja hacer ninguno.
- `bienes.actas_de_inventario_inicial` (T1-167): una por inventario (`un_acta_por_inventario`), con `empresa_id` y `linea` e índice por las dos, la huella del contenido, el PDF (`archivo_clave`, `archivo_version`, `archivo_huella`, `archivo_tamano`), las tres constancias de las partes (JSON), quién y cuándo, y la secuencia y la huella del registro de la auditoría. `bienes.comunicaciones_de_la_huella` (T1-167): medio (del 34.3), destinatarios (`cnrt`, `concedente`, `bcyl`, al menos uno), fecha de envío, las huellas del contenido y del acta, la constancia de envío (`constancia_clave`, `constancia_version`, `constancia_huella`, `constancia_tamano`), quién y cuándo, y el registro de la auditoría. En las dos, la base rechaza `DELETE`, `TRUNCATE` y todo `UPDATE`; `crm_app` solo tiene `select` e `insert`. `bienes.intenciones_de_pdf_del_acta` (T1-217, `0012-intenciones-de-los-pdf-del-acta.sql`): la intención de cada PDF del acta y de sus comunicaciones, con `empresa_id` y `linea`, tipo, el id del acta o la comunicación que la nombra, `archivo_clave` (única), huella, tamaño, quién y cuándo, y `estado`; nace `pendiente` (trigger `intencion_de_pdf_nace_pendiente`) y su único cambio es pasar a `asentada`, `huerfana` o `fallida` (trigger `intencion_de_pdf_se_concilia`); desde `0014` (T1-299), también a `borrada-con-retencion` o `huella-distinta`, y una `fallida` puede pasar a `asentada`, `huerfana`, `borrada-con-retencion` o `huella-distinta` (índice parcial `intenciones_de_pdf_del_acta_fallidas`); no se borra; `crm_app` tiene `select`, `insert` y `update`.
- `bienes.bienes_de_informe_conjunto` (migración `0007-bienes-de-informe-conjunto.sql`, T1-133): cada bien de un informe cerrado con su `empresa_id` (claves foráneas compuestas al informe y al bien), la `linea` y la `clase` que tenía al cierre. No cambia ni se borra; la migración la completa con los informes ya cerrados. La base rechaza `DELETE`, `TRUNCATE` y todo `UPDATE`; `crm_app` solo tiene `select` e `insert`.
- `bienes.pedidos_de_cierre_de_fotos` (migración `0017-cierre-manual-de-fotos.sql`, T1-398): `empresa_id` y `linea` con índice, el motivo, `cantidad` (1 a 20), quién y cuándo lo pidió, `estado` (`abierto`, `confirmado`, `rechazado` o `retirado`), la respuesta (quién, cuándo y el motivo del rechazo) y el retiro (`retirado_por`, `retirado_en` y `motivo_del_retiro`, migración `0018-retiro-del-pedido-de-cierre-de-fotos.sql`, T1-417). Los tres motivos son columnas `reservado` (T1-536): no salen en una exportación sin los datos reservados. Nace abierto y su único cambio, una vez, es la respuesta de otra persona o el retiro de quien lo pidió; se confirma solo con todas sus fotos `fallida`. `crm_app` tiene `select`, `insert` y `update`. `bienes.fotos_de_pedido_de_cierre`: cada foto del pedido con su `empresa_id` (claves foráneas compuestas), el hallazgo y, desde la migración `0024-cierre-de-fotos-que-no-se-pueden-asentar.sql` (T1-536), la versión y la huella del archivo encontrado (en `null` en las filas de antes); entra solo una `pendiente` que no esté en otro pedido abierto (trigger `foto_en_un_solo_pedido_abierto`) y no cambia; `crm_app` solo tiene `select` e `insert`. Ninguna de las dos se borra. El índice parcial `fotos_de_observacion_guardadas` (por `intentada_en`) es para las fotos de control.
- `bienes.fotos_guardadas_perdidas` (migración `0022-controles-perdidos-del-cierre-de-fotos.sql`, T1-423): una fila por foto y hallazgo, con su `empresa_id` (clave foránea compuesta a la foto) e índice, quién pidió o confirmó el cierre con el que se supo (ninguna ruta lo muestra) y cuándo; solo entra una `guardada`. `bienes.controles_salteados_del_cierre`: por cada foto de un pedido, las guardadas que se saltearon; cada una tiene que estar registrada como perdida (clave foránea) y entra solo a un pedido abierto. Se autoriza a través del pedido. Las dos rechazan `DELETE`, `TRUNCATE` y todo `UPDATE`; `crm_app` solo tiene `select` e `insert`.
- `bienes.pedidos_de_cierre_de_pdf` (migración `0023-cierre-manual-de-los-pdf-del-acta.sql`, T1-534): un pedido por intención, con `empresa_id` y `linea` e índice, el motivo y el de la respuesta (reservados), el hallazgo y cómo quedaría (la base lleva los pares posibles), la versión y la huella encontradas, quién y cuándo lo pidió y lo respondió. Uno abierto por intención (`un_pedido_abierto_por_pdf`); nace abierto y de una `pendiente`; se confirma solo con la intención ya en ese estado. `bienes.pdfs_asentados_perdidos`: una fila por PDF y hallazgo, solo de uno `asentada`. `bienes.controles_salteados_del_cierre_de_pdf`: los que se saltearon en cada pedido, registrados antes como perdidos (clave foránea). Las tres rechazan `DELETE` y `TRUNCATE`, y las dos últimas, todo `UPDATE`.
- `bienes.reclamos_de_la_ac`: `empresa_id`, `linea` y `ramal` con índice (contrato 7.2.10.2) y clave foránea compuesta al bien; fecha, referencia, descripción, `estado_constatado` (opcional, de la escala) y `version`. La base rechaza `DELETE`, `TRUNCATE` y el cambio de empresa; `crm_app` tiene `select`, `insert` y `update`.
- `bienes.constataciones_de_reclamo` (migración `0010-constatacion-del-reclamo.sql`, T1-175): una por reclamo (`una_constatacion_por_reclamo`), con el estado que figura en el acta, nombre y cargo de quien constató según el acta, la fecha de la constatación, el PDF (`archivo_clave`, `archivo_version`, `archivo_huella` única entre los reclamos de la empresa (trigger `huella_del_acta_unica_por_empresa`), `archivo_tamano`), quién y cuándo, y el registro de la auditoría. `bienes.confirmaciones_de_constatacion`: una por constatación y por reclamo, quién y cuándo y el registro de la auditoría; la base exige que confirme otra persona. `bienes.comunicaciones_de_constatacion`: como las del inventario, con la huella del acta de constatación. Se autorizan a través del reclamo (no llevan empresa, línea ni ramal propios). En las tres, la base rechaza `DELETE`, `TRUNCATE` y todo `UPDATE`; `crm_app` solo tiene `select` e `insert`. El trigger `reclamo_datos_de_la_ac_inmutables` rechaza también cambiar el bien de un reclamo con acta.
- `bienes.constataciones_anteriores_a_la_tdp` (migración `0027-constataciones-anteriores-a-la-tdp.sql`, T1-369): una por constatación, con el inventario inicial que la marcó, la fecha de la TdP que rige, la cita, quién y cuándo, y el registro de la auditoría. La base solo admite un acta anterior a esa TdP y de la empresa del inventario, y rechaza `DELETE`, `TRUNCATE` y todo `UPDATE`; `crm_app` solo tiene `select` e `insert`. Se autoriza a través del reclamo.
- `bienes.textos_de_la_auditoria` (migración `0021-textos-de-la-auditoria.sql`, T1-499): `recurso`, `campo`, `texto` (reservado), `empresa_id`, quién y cuándo. La base rechaza `DELETE`, `TRUNCATE` y todo `UPDATE`; `crm_app` solo tiene `select` e `insert`. La misma migración marca `reservado` las columnas de origen: `relevamientos.responsable`, `.estado_juridico` y `.contratos_y_gravamenes`, `fotos_de_observacion.autor` y `.nombre`, `ocupaciones.detalle`, `reclamos_de_la_ac.descripcion`, `bienes.origen_archivo`, y las copias congeladas `informes_conjuntos.contenido` e `inventarios_iniciales.contenido`. La exportación sin los reservados las deja afuera enteras.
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
| `estado` | `bueno` \| `regular` \| `malo` \| `fuera_de_servicio` (opcional) | El estado del bien en esta versión (REQ-BIE-007); solo está si se cargó (campo agregado en T1-77, compatible) |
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
| `archivo` | string | Siempre «[reservado]»: lo escribe quien importa y puede nombrar a una persona (T1-499) |
| `huella` | string | SHA-256 del contenido |
| `filas` | `{ leidas, cargadas, yaCargadas, sinUbicar, duplicadas, excluidas, rechazadas }` | El resumen del informe (números) |
| `bienesNuevos` | string[] | Los bienes que dio de alta esta importación |
| `autor` | string | `usuario:<id>` de quien importó |

Reservados: ninguno.

### `bienes.relevamiento-registrado` · versión 2

Lo publica el alta del relevamiento de un bien transferido (REQ-BIE-003). Lo leen REG (informe conjunto, T1-76) y WEB. La versión 2 (T1-499) quita el responsable, el estado jurídico y el texto de los contratos. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `relevamientoId` | string | Id del relevamiento (`rlv_…`) |
| `bienId` | string | El bien transferido |
| `empresaId` | string | Empresa dueña del registro (la del bien) |
| `version` | number | 1 en el alta, uno más en cada cambio |
| `existencia` | `verificada` \| `faltante` \| `no_relevada` | Contrato 6.1.1 |
| `estadoFisico` | string \| null | Estado físico |
| `contratosYGravamenes` | `{ tipo: contrato \| gravamen }[]` | Contrato 6.1.6, solo qué son |
| `fecha` | string \| null | AAAA-MM-DD del relevamiento |
| `autor` | string | `usuario:<id>` de quien lo cargó |

Reservados: ninguno.

### `bienes.relevamiento-modificado` · versión 2

Lo publica cada cambio de un relevamiento (REQ-BIE-003). Datos: los mismos de `bienes.relevamiento-registrado` con los valores nuevos, más `cambios` (string[]: los campos que cambiaron).

Reservados: ninguno.

### `bienes.ocupacion-registrada` · versión 2

Lo publica el alta de una ocupación de un inmueble (REQ-BIE-004). Lo leen REG y WEB (capa geográfica). Nunca lleva la identidad del ocupante. La versión 2 (T1-499) quita el detalle. Datos:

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
| `desde` | string \| null | AAAA-MM-DD desde cuándo se conoce |
| `liberadaEl` | string \| null | AAAA-MM-DD en que se liberó la zona |
| `autor` | string | `usuario:<id>` de quien la cargó |

Reservados: ninguno.

### `bienes.ocupacion-modificada` · versión 2

Lo publica cada cambio de una ocupación (REQ-BIE-004). Datos: los mismos de `bienes.ocupacion-registrada` con los valores nuevos, más `cambios` (string[]: los campos que cambiaron; `ocupante` si cambió la identidad, sin su valor).

Reservados: ninguno.

### `bienes.observacion-registrada` · versión 2

Lo publica el alta de una observación sobre el estado de un bien transferido (REQ-BIE-005). Lo leen REG (inventario con las discrepancias) y NOT. Desde T1-135 sale en la transacción del alta, antes de subir las fotos, así que `fotos` va vacío: cada foto llega con `bienes.observacion-ampliada` cuando el almacén la guarda. La versión 2 (T1-499) quita el autor y el nombre del archivo de cada foto. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `observacionId` | string | Id de la observación (`obs_…`) |
| `bienId` | string | El bien transferido, que queda «en discrepancia» |
| `empresaId` | string | Empresa dueña del registro (la del bien) |
| `texto` | string | Qué se observa (contrato 6.1.3) |
| `datoDelAnexo` | `{ campo: string, valor: string }` | El dato del anexo del PBCP que contradice |
| `pideDesafectacion` | boolean | Si pide la desafectación del bien (contrato 6.1.3) |
| `fotos` | `{ huella, capturadaEn }[]` | Huella SHA-256 y la hora de captura (ISO 8601) |
| `autor` | string | `usuario:<id>` de quien la cargó |

Reservados: ninguno.

### `bienes.observacion-ampliada` · versión 2

Lo publica cada vez que se suman fotos a una observación (REQ-BIE-005), también las del alta (T1-135), cuando el almacén las guardó. Datos: los mismos de `bienes.observacion-registrada`, con `fotos` solo las que se sumaron (la `huella` es la que calculó el servidor) y `autor` quien las sumó.

Reservados: ninguno.

### `bienes.informe-conjunto-cerrado` · versión 1

Lo publica el cierre del informe conjunto de una empresa y una línea (REQ-BIE-003). Lo leen REG (inventario inicial) y NOT. Nunca lleva la identidad de los ocupantes. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `informeId` | string | Id del informe (`inc_…`) |
| `empresaId` | string | Empresa del informe |
| `linea` | string | Línea |
| `bienes` | number | Bienes transferidos del informe |
| `bienesEnDiscrepancia` | string[] | Los bienes con alguna observación (contrato 6.1.5) |
| `cerradoEn` | string | Instante del cierre |
| `autor` | string | `usuario:<id>` de quien lo cerró |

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

### `bienes.inventario-inicial-congelado` · versión 2

Lo publica el congelamiento del inventario inicial de una empresa y una línea para el Acta de TdP (REQ-BIE-006). Lo leen OBR, MAN y REG: es la línea de base de los dos primeros años (contrato 9.6.7). La versión 2 (T1-167; ADR 0017) quita `partes`: el congelamiento no dice quién firmó. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `inventarioId` | string | Id del inventario (`bii_…`) |
| `empresaId` | string | Empresa del inventario |
| `linea` | string | Línea |
| `informeConjuntoId` | string | El informe conjunto cerrado del que sale |
| `fechaDelActa` | string | AAAA-MM-DD del Acta de TdP |
| `referenciaDelActa` | string | Número o identificación del acta |
| `huella` | string | SHA-256 del JSON canónico del contenido: la que se imprime en el acta |
| `bienes` | number | Bienes transferidos del inventario |
| `bienesEnDiscrepancia` | string[] | Los bienes con alguna observación (contrato 6.1.5) |
| `congeladoEn` | string | Instante del congelamiento |
| `autor` | string | `usuario:<id>` de quien lo congeló; con un pedido, quien lo confirmó (quien pidió va en `bienes.congelamiento-confirmado`) |

Reservados: ninguno.

### `bienes.foto-guardada-perdida` · versión 1

Lo publica un pedido de cierre, o su confirmación aunque responda 409, que encontró que una foto guardada, que servía para comprobar el almacén, ya no está o no tiene la retención (REQ-BIE-005; T1-423). Es una pérdida de evidencia para investigar: la foto sigue `guardada`. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `fotoId`, `observacionId`, `bienId` | string | La foto, su observación y su bien |
| `empresaId` | string | Empresa de la foto |
| `linea` | string | Línea del bien |
| `hallazgo` | `archivo-ausente` \| `sin-retencion-compliance` | Lo que respondió el almacén |
| `en` | string | Cuándo se supo |

No lleva quién pidió o confirmó ni de qué foto era: pueden ser de otra empresa (contrato 7.2.10.2).

Reservados: ninguno.

### `bienes.congelamiento-pedido` · versión 1

Lo publica el pedido de congelar el inventario inicial de una línea (REQ-BIE-006; T1-476). Todavía no se congeló nada. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `pedidoId` | string | Id del pedido (`pci_…`) |
| `empresaId` | string | Empresa del inventario |
| `linea` | string | Línea |
| `estado` | `abierto` \| `confirmado` \| `rechazado` \| `retirado` \| `sin_efecto` | Cómo quedó el pedido: acá, `abierto` |
| `fechaDelActa` | string | AAAA-MM-DD del Acta de TdP |
| `referenciaDelActa` | string | Número o identificación del acta |
| `huella` | string | SHA-256 de lo que se pidió congelar |
| `pedidoPor` | string | `usuario:<id>` de quien lo pidió |
| `inventarioId` | string \| null | El inventario congelado, con `confirmado` o `sin_efecto` |
| `en` | string | Instante del cambio |
| `autor` | string | `usuario:<id>` de quien lo pidió o lo respondió; con `sin_efecto`, de quien congeló |

No lleva el motivo escrito, que está solo en el pedido.

Reservados: ninguno.

### `bienes.congelamiento-confirmado` · versión 1

Lo publica la confirmación por otra persona, junto con `bienes.inventario-inicial-congelado` (REQ-BIE-006; T1-476). Datos: los mismos de `bienes.congelamiento-pedido`, con `estado: "confirmado"` y el `inventarioId`.

Reservados: ninguno.

### `bienes.congelamiento-rechazado` · versión 1

Lo publica el rechazo por otra persona: no se congeló nada (REQ-BIE-006; T1-476). Datos: los mismos de `bienes.congelamiento-pedido`, con `estado: "rechazado"`. No lleva el motivo.

Reservados: ninguno.

### `bienes.congelamiento-retirado` · versión 1

Lo publica el retiro por quien lo pidió: no se congeló nada (REQ-BIE-006; T1-476). Datos: los mismos de `bienes.congelamiento-pedido`, con `estado: "retirado"`. No lleva el motivo.

Reservados: ninguno.

### `bienes.congelamiento-sin-efecto` · versión 1

**Ya no se publica** (T1-478): se documenta para leer los guardados. Lo publicaba el congelamiento en un solo paso cuando la línea tenía un pedido abierto (REQ-BIE-006; T1-476). Datos: los mismos de `bienes.congelamiento-pedido`, con `estado: "sin_efecto"`, el `inventarioId` de lo congelado sin él y, en `autor`, quien congeló.

Reservados: ninguno.

### `bienes.acta-del-inventario-cargada` · versión 1

Lo publica la carga del acta del inventario inicial firmada fuera del sistema (REQ-BIE-006; ADR 0017, A). Lo leen REG y OBR. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `actaId` | string | Id del acta (`aii_…`) |
| `inventarioId` | string | Id del inventario |
| `empresaId` | string | Empresa del inventario |
| `linea` | string | Línea |
| `huellaDelContenido` | string | La huella del contenido congelado, la impresa en el acta |
| `huellaDelActa` | string | SHA-256 del PDF del acta |
| `partes` | string[] | Las partes de la constancia de quién firmó según el acta (lo que cargó una persona mirando el PDF) |
| `cargadaEn` | string | Instante de la carga |
| `autor` | string | `usuario:<id>` de quien la cargó |

Reservados: ninguno.

### `bienes.huella-del-inventario-comunicada` · versión 1

Lo publica el registro de la comunicación fehaciente de la huella del inventario y la del acta (REQ-BIE-006; contrato 34.3; ADR 0017, D). Lo lee REG. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `comunicacionId` | string | Id de la comunicación (`chi_…`) |
| `inventarioId` | string | Id del inventario |
| `empresaId` | string | Empresa del inventario |
| `linea` | string | Línea |
| `medio` | string | `carta_documento`, `nota_con_cargo` o `correo_electronico` |
| `destinatarios` | string[] | `cnrt`, `concedente` y/o `bcyl` |
| `fechaDeEnvio` | string | AAAA-MM-DD del envío |
| `huellaDelContenido` | string | La huella del contenido congelado |
| `huellaDelActa` | string | SHA-256 del PDF del acta |
| `registradaEn` | string | Instante del registro |
| `autor` | string | `usuario:<id>` de quien la registró |

Reservados: ninguno.

### `bienes.pdf-del-acta-conciliado` · versión 1

Lo publica la conciliación con el almacén por cada marca de un PDF del acta o de una comunicación cuya carga se cortó (REQ-BIE-006; contrato 5.4.2; T1-400). Lo que encontró en el almacén está en la auditoría. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `intencionId` | string | Id de la intención de la carga (`ipa_…`) |
| `inventarioId` | string | Id del inventario |
| `empresaId` | string | Empresa del inventario |
| `linea` | string | Línea |
| `tipo` | `acta` \| `constancia-de-envio` | Qué PDF es |
| `documentoId` | string | El acta (`aii_…`) o la comunicación (`chi_…`) que lo iba a nombrar; si no se confirmó, no existe |
| `estadoAnterior` | `pendiente` \| `fallida` | Cómo estaba |
| `estado` | `asentada` \| `huerfana` \| `fallida` \| `borrada-con-retencion` \| `huella-distinta` | Cómo quedó |
| `huella` | string | SHA-256 del PDF que se quiso cargar |
| `en` | string | Instante de la corrida |
| `autor` | string | `sistema:bienes.conciliar-pdfs-del-acta` |

Una `fallida` puede publicar otro más adelante, si el archivo aparece (T1-299).

Reservados: ninguno.

### `bienes.cierre-de-pdf-pedido` · versión 1

Lo publica el pedido de cerrar a mano un PDF pendiente del acta o de una comunicación (REQ-BIE-006; T1-534). Todavía no cambió el PDF. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `cierreId` | string | Id del pedido (`cpd_…`) |
| `empresaId`, `linea` | string | Empresa y línea del inventario |
| `estado` | `abierto` \| `confirmado` \| `rechazado` \| `retirado` | Cómo quedó el pedido: acá, `abierto` |
| `intencionId`, `inventarioId` | string | La carga del PDF (`ipa_…`) y su inventario |
| `tipo` | `acta` \| `constancia-de-envio` | Qué PDF es |
| `hallazgo` | string | Lo que se encontró en el almacén al pedir (los valores, en `COMO_QUEDA_EL_PDF`) |
| `quedaria` | `fallida` \| `huerfana` \| `huella-distinta` \| `borrada-con-retencion` | Cómo queda el PDF si se confirma |
| `pedidoPor` | string | `usuario:<id>` de quien lo pidió |
| `en` | string | Instante del pedido, de la respuesta o del retiro |
| `autor` | string | `usuario:<id>` de quien lo pidió, lo confirmó, lo rechazó o lo retiró |

No lleva los motivos.

Reservados: ninguno.

### `bienes.cierre-de-pdf-confirmado` · versión 1

Lo publica la confirmación por otra persona: el PDF quedó como dice `quedaria` (REQ-BIE-006; T1-534). No sale además `bienes.pdf-del-acta-conciliado`: quien siga el estado de los PDF escucha los dos. Datos: los mismos de `bienes.cierre-de-pdf-pedido`.

Reservados: ninguno.

### `bienes.cierre-de-pdf-rechazado` · versión 1

Lo publica el rechazo por otra persona: el PDF no cambió (REQ-BIE-006; T1-534). Datos: los mismos de `bienes.cierre-de-pdf-pedido`.

Reservados: ninguno.

### `bienes.cierre-de-pdf-retirado` · versión 1

Lo publica el retiro del pedido por quien lo pidió: el PDF no cambió (REQ-BIE-006; T1-534). Datos: los mismos de `bienes.cierre-de-pdf-pedido`.

Reservados: ninguno.

### `bienes.pdf-asentado-perdido` · versión 1

Lo publica un pedido de cierre, o su confirmación aunque responda 409, que encontró que un PDF asentado, que servía para comprobar el almacén, ya no está o no tiene la retención (REQ-BIE-006; T1-534). Es una pérdida de evidencia para investigar: el PDF sigue `asentada`. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `intencionId`, `inventarioId`, `documentoId` | string | La carga del PDF, su inventario y el acta o la comunicación que lo nombra |
| `tipo` | `acta` \| `constancia-de-envio` | Qué PDF es |
| `empresaId`, `linea` | string | Empresa y línea del inventario |
| `hallazgo` | `archivo-ausente` \| `sin-retencion-compliance` | Lo que respondió el almacén |
| `en` | string | Cuándo se supo |

No lleva quién pidió o confirmó ni de qué PDF era: pueden ser de otra empresa (contrato 7.2.10.2).

Reservados: ninguno.

### `bienes.reclamo-registrado` · versión 1

Lo publica el alta de un reclamo de la AC sobre un bien (REQ-BIE-007). Lo lee REG (informes a la AC). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `reclamoId` | string | Id del reclamo (`rac_…`) |
| `bienId` | string | El bien reclamado |
| `empresaId` | string | Empresa del reclamo y del bien |
| `linea` | string | Línea del bien |
| `ramal` | string \| null | Ramal del bien |
| `version` | number | 1 en el alta, uno más en cada cambio |
| `fecha` | string | AAAA-MM-DD del reclamo |
| `referencia` | string | Nota, acta o expediente de la AC |
| `descripcion` | string | Siempre «[reservado]»: puede nombrar a quien reclama (T1-499) |
| `estadoConstatado` | `bueno` \| `regular` \| `malo` \| `fuera_de_servicio` \| null | El estado en que la AC constató el bien, si lo dijo |
| `calificacion` | `no_sancionable` \| `deterioro_respecto_del_inicio` \| `pendiente_de_constatacion` \| `fuera_de_la_linea_de_base` \| `sin_linea_de_base` | La calificación al publicarse (contrato 9.6.7) |
| `autor` | string | `usuario:<id>` de quien lo cargó |

Reservados: ninguno.

### `bienes.reclamo-modificado` · versión 1

Lo publica cada cambio de un reclamo (REQ-BIE-007). Datos: los mismos de `bienes.reclamo-registrado` con los valores nuevos, más `cambios` (string[]: `bienId` o `descripcion`; la fecha, la referencia y el estado constatado no se cambian, y el bien solo en un reclamo sin constatación).

Reservados: ninguno.

### `bienes.constatacion-del-reclamo-adjuntada` · versión 1

Lo publica la carga del acta de constatación de la AC en un reclamo (REQ-BIE-007; ADR 0017, A; T1-175). Lo lee REG (informes a la AC). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `reclamoId` | string | Id del reclamo (`rac_…`) |
| `constatacionId` | string | Id del acta de constatación (`cra_…`) |
| `bienId` | string | El bien reclamado |
| `empresaId` | string | Empresa del reclamo |
| `linea` | string | Línea del bien |
| `ramal` | string \| null | Ramal del bien |
| `estadoConstatado` | `bueno` \| `regular` \| `malo` \| `fuera_de_servicio` | El estado que figura en el acta (lo cargó una persona mirando el PDF) |
| `fechaDeConstatacion` | string | AAAA-MM-DD de la constatación que figura en el acta |
| `huellaDelActa` | string | SHA-256 del PDF del acta de constatación |
| `confirmada` | boolean | `false`: falta la confirmación de otra persona |
| `calificacion` | string | La calificación que queda (contrato 9.6.7): sin confirmar, nunca `no_sancionable` |
| `en` | string | Instante de la carga |
| `autor` | string | `usuario:<id>` de quien la cargó |

Reservados: ninguno.

### `bienes.constatacion-del-reclamo-confirmada` · versión 1

Lo publica la confirmación del escudo por una persona distinta de quien cargó el acta de constatación (REQ-BIE-007; T1-175). Lo lee REG. Datos: los mismos de `bienes.constatacion-del-reclamo-adjuntada`, con `confirmada: true`, la `calificacion` que queda (`no_sancionable` dentro de los 2 años sin deterioro), `en` (instante de la confirmación) y `autor` (quien confirmó).

Reservados: ninguno.

### `bienes.constatacion-anterior-a-la-tdp-marcada` · versión 1

Lo publica la confirmación del congelamiento de un inventario inicial, uno por cada constatación que queda anterior al Acta de TdP que rige (REQ-BIE-007; contrato 9.6.7 y 5.4.2; T1-369). Lo lee REG. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `reclamoId` | string | Id del reclamo |
| `constatacionId` | string | Id del acta de constatación marcada |
| `bienId` | string | El bien reclamado |
| `empresaId` | string | Empresa del reclamo |
| `linea` | string | Línea del reclamo: puede no ser la que se congeló |
| `ramal` | string \| null | Ramal del reclamo |
| `inventarioInicialId` | string | El inventario inicial que la marcó |
| `fechaDeConstatacion` | string | AAAA-MM-DD que figura en el acta de constatación |
| `fechaDeLaTdp` | string | AAAA-MM-DD del Acta de TdP que rige para el bien |
| `calificacion` | string | La calificación que queda (contrato 9.6.7), nunca `no_sancionable` |
| `en` | string | Instante del congelamiento |
| `autor` | string | `usuario:<id>` de quien lo confirmó |

Reservados: ninguno.

### `bienes.huella-de-la-constatacion-comunicada` · versión 1

Lo publica el registro de la comunicación fehaciente de la huella del acta de constatación (REQ-BIE-007; contrato 34.3; ADR 0017, D; T1-175). Lo lee REG. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `comunicacionId` | string | Id de la comunicación (`ccc_…`) |
| `reclamoId` | string | Id del reclamo |
| `constatacionId` | string | Id del acta de constatación |
| `empresaId` | string | Empresa del reclamo |
| `linea` | string | Línea |
| `ramal` | string \| null | Ramal |
| `medio` | `carta_documento` \| `nota_con_cargo` \| `correo_electronico` | Medio fehaciente (contrato 34.3) |
| `destinatarios` | string[] | `cnrt`, `concedente` o `bcyl` |
| `fechaDeEnvio` | string | AAAA-MM-DD del envío |
| `huellaDelActa` | string | SHA-256 del PDF del acta de constatación comunicada |
| `registradaEn` | string | Instante del registro |
| `autor` | string | `usuario:<id>` de quien la registró |

Reservados: ninguno.

### `bienes.cierre-de-fotos-pedido` · versión 1

Lo publica el pedido de dar por perdidas fotos de las observaciones, o de cerrar las que están y no se pueden asentar (REQ-BIE-005; T1-398 y T1-536). Todavía no cambió ninguna foto. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `cierreId` | string | Id del pedido (`cdf_…`) |
| `empresaId` | string | Empresa de las fotos |
| `linea` | string | Línea de los bienes al pedir |
| `estado` | `abierto` \| `confirmado` \| `rechazado` \| `retirado` | Cómo quedó el pedido: acá, `abierto` |
| `fotos` | `{ fotoId, observacionId, bienId, hallazgo }[]` | Cada foto y lo que se encontró al pedir: `archivo-ausente`, `sin-retencion-compliance` o, desde T1-536, `otra-huella`, `archivo-sin-huella`, `otro-tipo`, `informe-inicial-cerrado` o `bien-no-transferido`. Sin la versión ni la huella encontradas |
| `pedidoPor` | string | `usuario:<id>` de quien lo pidió |
| `en` | string | Instante del pedido, de la respuesta o del retiro |
| `autor` | string | `usuario:<id>` de quien lo pidió, lo confirmó, lo rechazó o lo retiró |

No lleva el motivo escrito: está en el pedido y en la tabla reservada.

Reservados: ninguno.

### `bienes.cierre-de-fotos-confirmado` · versión 1

Lo publica la confirmación por otra persona: las fotos quedaron `fallida`, que no vuelve atrás (REQ-BIE-005; T1-398). Datos: los mismos de `bienes.cierre-de-fotos-pedido`, con `estado: "confirmado"`.

Reservados: ninguno.

### `bienes.cierre-de-fotos-rechazado` · versión 1

Lo publica el rechazo por otra persona: ninguna foto cambió (REQ-BIE-005; T1-398). Datos: los mismos de `bienes.cierre-de-fotos-pedido`, con `estado: "rechazado"`. No lleva el motivo del rechazo.

Reservados: ninguno.

### `bienes.cierre-de-fotos-retirado` · versión 1

Lo publica el retiro del pedido por quien lo pidió: ninguna foto cambió y todas quedan libres para otro pedido (REQ-BIE-005; T1-417). Datos: los mismos de `bienes.cierre-de-fotos-pedido`, con `estado: "retirado"`; `autor` es quien lo pidió. No lleva el motivo del retiro.

Reservados: ninguno.
