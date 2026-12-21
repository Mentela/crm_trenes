# Módulo de sucesos y emergencias

Paquete `@crm/sucesos`, esquema `sucesos`. Registra los accidentes e incidencias de la concesión, los clasifica con las tipologías del pliego, controla el aviso inicial con los once datos mínimos, deriva los avisos del plan de respuesta ante emergencias (PRE), cuenta los relojes y arma el expediente. Requisitos: [plan/requisitos/SUC.md](../../plan/requisitos/SUC.md). Fuentes: técnico art. 8 y anexo 1 (SO-001 y SO-PE-001 de BCyL, que rigen mientras el concesionario no presente su PRE); contrato 7.6, 9.3, 24 y 26 y anexo IV; convenios del anexo 4 de los PBCP.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests, cada una con su artículo: catálogos y clasificación (`catalogos.ts`, `clasificacion.ts`), once datos del aviso inicial (`avisoInicial.ts`), derivación de avisos (`derivacion.ts`) y motivos de hecho relevante (`hechoRelevante.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica el evento |
| `src/http/` | `crearPluginDeSucesos(dependencias)`: el plugin de Fastify que monta `apps/api`. Las dependencias (`DependenciasDeSucesos`) son la base, las fechas de la concesión y el puerto `consultasDeRed` de red ferroviaria (ADR 0009 §2), más un calendario administrativo opcional y el almacén de evidencias (`almacen`, `crearAlmacen` de `@crm/archivos`; sin él, cargar o verificar evidencias responde 503) |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/web/` | Pantallas: `paginasDelModulo` (descriptores de `@crm/ui`) que monta `apps/web` bajo `/modulos/sucesos` |
| `src/worker.ts` | `suscriptores` y `tareas` que registra `apps/worker` |
| `src/contratos.ts` | Lo único que puede importar otro módulo: eventos y tipos públicos |

## Datos

- Todo registro del esquema rechaza `DELETE` y `TRUNCATE` en la base (`sucesos.rechazar_borrado()`, migración `0001-inalterabilidad.sql`): se conserva durante la concesión y 10 años más (contrato 24.3.3). Cada tabla nueva de registros lleva los dos triggers y su fecha de conservación: `conservar_hasta`, que calcula `conservarHasta({ finDeConcesion, aniosDeConservacion })` de `src/dominio/conservacion.ts` (10 años o más, de la configuración de la app) y que la base deja extender pero no acortar.
- Tablas (`db/migraciones/0002-suceso.sql`, tipos en `src/db/esquema.ts`): `sucesos` (la raíz, con `empresa_id`, `linea`, `ramal` y `km`, índice por los tres primeros y número único por empresa), y las que cuelgan de ella por `suceso_id`: `personas_del_suceso`, `relojes_del_suceso`, `avisos_del_suceso` y `comunicaciones_del_suceso`. Las hijas no repiten empresa ni ubicación: se autorizan cargando el suceso, y la base no deja pasarlas a otro suceso ni cambiar la empresa del suceso. Una comunicación no cambia lo comunicado: solo se completan una vez la hora de envío y la constancia.
- Alta y edición (`db/migraciones/0005-alta-del-suceso.sql`, T1-22; casos de uso en `src/aplicacion/sucesos.ts`): el suceso guarda además si la ubicación cae fuera de la concesión a la fecha del suceso (`fuera_de_la_concesion`, con `tramo_id` si está dentro; lo responde `ConsultasDeRed.tramo` dentro de la transacción, y fuera de la concesión no se rechaza), las marcas de incendio, derrame y daño ambiental, la no conformidad o deficiencia de seguridad (va al registro `sgso`; nunca un accidente) y los datos faltantes de los once (`datos_faltantes`). La base no deja un suceso «informado» con datos faltantes. El número visible es correlativo por empresa, línea y año del suceso (`BEL-2027-0001`, `dominio/numeracion.ts`). El conductor y el jefe de tren van a `personas_del_suceso` (uno por rol). Los relojes que corren (`dominio/relojes.ts`) quedan en `relojes_del_suceso`; una edición recalcula los abiertos y descarta, con ese fundamento, los que ya no corresponden. Con bienes afectados cargados en su daño de terceros (REQ-SUC-027, T1-328), la edición no cambia la línea ni la fecha civil del suceso (`fechaCivilAR` de `horaSuceso`): responde 409 `suceso-con-bienes-afectados` sin escribir nada, porque cada bien quedó ubicado a esa fecha y en esa línea y es inalterable (ADR 0009 §2; técnico 8.3); la línea y la fecha se corrigen antes de cargar los bienes. La hora dentro del mismo día civil, el ramal y el km del suceso sí cambian: el bien tiene su propio ramal y km. Cargar un bien comparte el suceso (`FOR KEY SHARE`) antes de leer su línea y su fecha: una edición en curso termina antes y el bien se ubica con lo nuevo; una que llega después ve el bien.
- Expediente (`db/migraciones/0003-expediente.sql`): `expedientes_del_suceso` (uno por suceso), `documentos_del_suceso` (el tipo de `dominio/expediente.ts`, inalterable), `versiones_de_documento` (contenido y huella SHA-256, numeradas 1, 2, 3… sin saltos; la corrección desde la segunda dice su motivo), `firmas_de_documento` (cargo que firma y huella de lo firmado; una por cargo y versión, siempre sobre la vigente), `medidas_del_suceso` (origen, responsable, vencimiento y estado; «verificada» exige la evaluación de eficacia) y `evidencias_del_suceso` (clave y versión en `@crm/archivos`, huella SHA-256, autor como identificador, hora de captura con su origen y hora de carga). Todas cuelgan del suceso por `suceso_id`, con clave foránea compuesta cuando además cuelgan de un documento, una versión o una medida. Una versión firmada no se modifica: corregir es agregar la siguiente y la anterior queda con sus firmas. Documentos, firmas y evidencias no admiten ningún UPDATE salvo extender `conservar_hasta`.
- Documentos y firmas del expediente (`db/migraciones/0006-expediente-documentos-y-firmas.sql`, T1-24; casos de uso en `src/aplicacion/expediente.ts`): el expediente guarda además si hubo un tren de un operador, si hubo daños y si fue en un paso a nivel o cruce irregular (lo que decide los documentos exigidos con `requisitosDelExpediente`), y su `version`. Se presenta una sola vez y solo completo (`validarExpediente`): después la base no deja cambiarlo. La presentación cumple el reloj `expediente` de `relojes_del_suceso` (5 días hábiles administrativos desde el suceso). Las firmas de una versión anterior no cierran la vigente. `documentos_del_suceso.reservado` lo pone la base según el tipo (informe /03 y denuncia, Ley 25.326) y su contenido, en `versiones_de_documento`, no sale por ninguna ruta general. Lo presenta solo un usuario con rol `concesionario` de la empresa del suceso (`validarQuienPresenta`, T1-89): un subcontratista o un operador con el suceso en su alcance reciben 403. Todo lo que toca el expediente bloquea en el mismo orden, suceso, expediente y documentos (`BloqueoDelSuceso` en `src/aplicacion/delSuceso.ts`): editar el suceso o el expediente, presentarlo y cerrar el cruce irregular toman el suceso con FOR UPDATE; cargar, con FOR KEY SHARE; corregir y firmar, con FOR NO KEY UPDATE, así las correcciones y firmas de un suceso se esperan entre sí en orden de llegada (una firma que llega detrás de una corrección responde 409 por versión no vigente) sin trabar a quien carga. Todo eso, también editar el suceso (`editarSuceso`, T1-223) y escribir un daño de terceros (cargar un bien o un costo, firmar la planilla y avanzar la reconstrucción; `danoParaEscribir`, T1-347), se autoriza antes de bloquear y se vuelve a autorizar con las filas bloqueadas (las cuatro escrituras del daño toman el daño con FOR UPDATE y después el suceso con FOR KEY SHARE, así una edición del ramal en curso termina antes y se autorizan con el ramal nuevo): quien no ve el suceso recibe 404 sin esperar bloqueos ajenos. Una firma sobre un expediente al que, mientras se firmaba, le cambiaron quién firma (el operador o su empresa) responde 409; otro cambio del expediente no la frena. El operador que firmó el acta conjunta lee su propia firma (`GET /sucesos/firmas/:id`) y nada más del suceso.
- Lectura auditada de los datos reservados (T1-87; REQ-SUC-007 y REQ-SUC-024; caso de uso en `src/aplicacion/datosReservados.ts`): `POST /sucesos/:id/datos-reservados/lecturas` con `{ motivo }` devuelve las personas del suceso con sus datos y lesiones, el informe /03 y la denuncia con todas sus versiones, y cada pedido de informe con el agente y lo pedido (/06) y su descargo (/07). Exige el rol `datos_reservados` por nombre (403) además de uno que permita leer, el motivo (422) y el alcance del suceso (404). Cada lectura deja en la auditoría (`leer` sobre `sucesos.datos-reservados/<sucesoId>`) el usuario, el suceso, el motivo y los nombres de los campos leídos (`camposLeidos` de `dominio/datosReservados.ts`), nunca sus valores; la respuesta va con `cache-control: no-store` y el detalle del suceso la muestra sin cachearla (`src/web/LecturaReservada.tsx`).
- Firmas atadas a quien firma (`db/migraciones/0007-firmas-atadas-a-quien-firma.sql`, revisión de la PR #86; `validarQuienFirma` de `dominio/expediente.ts`): el expediente registra `empresa_operadora` (distinta de la del suceso; no cambia después de que firmó el operador). El cargo `operador` lo firma solo un usuario con rol `operador` de esa empresa (422 si el expediente no la registra, 403 si firma otro); los demás cargos, solo un usuario con rol `concesionario` de la empresa del suceso (403 para el operador, un subcontratista u otra empresa). Una misma persona (`firmado_por`) no firma dos cargos de la misma versión (409; `unique (version_id, firmado_por)`). Esas reglas de empresa y rol son `validarEmpresaQueFirma`.
- Cada cargo lo firma quien lo ocupa (`db/migraciones/0017-firma-con-cargo-ocupado.sql`, T1-91; ADR 0013, opción A; `validarQuienFirma` y `CARGO_DEL_FIRMANTE` de `dominio/expediente.ts`): además de la empresa y el rol, quien firma un documento del expediente ocupa el cargo funcional del firmante (claim `cargos` del token, `ocupaCargo` de `@crm/identidad`) en la línea y el ramal del suceso; si no, 403. Los firmantes `concesionario` y `operador` del acta conjunta y del informe conjunto final son los cargos `responsable_concesionario` y `responsable_operador`; los demás se llaman igual que su cargo. Cada firma guarda en `cargo_ocupado` el cargo como lo ocupaba quien firmó (`cargo`, `cargo@linea` o `cargo@linea/ramal`; el más específico para la ubicación del suceso), y quién es `firmado_por`; la base exige el cargo en toda firma nueva y que sea el del firmante (las firmas anteriores a T1-91 quedan con el cargo nulo). La respuesta de la firma y las firmas de cada versión lo muestran (`cargoOcupado`). La planilla de costos de daños /04 exige el cargo `jefe_up` desde T1-240 (abajo, en daños de terceros); el informe de investigación (T1-30) sigue exigiendo solo empresa y rol (`validarEmpresaQueFirma`): qué cargo lo firma no está en el catálogo del ADR 0013.
- Pedidos de informe y descargos (`db/migraciones/0008-pedidos-de-informe-y-cruces.sql`, T1-25; REQ-SUC-007; casos de uso en `src/aplicacion/pedidosDeInforme.ts`): cada registro se parte en dos tablas. `pedidos_de_informe` y `descargos_de_pedido` guardan solo ids y horas (notificación; firma y recepción del descargo, uno por pedido); `pedidos_de_informe_reservados` (el agente, por nombre o legajo, y lo que se le pregunta, formulario /06) y `descargos_reservados` (lo que responde, /07) guardan el dato con su huella SHA-256 y llevan el comentario `reservado`: solo las lee la lectura auditada con el rol de datos reservados (T1-87, abajo), y la exportación las deja fuera (T1-56). Cada pedido abre su reloj de 48 h en `relojes_del_suceso` (clave `pedido_de_informe:<id>`, `relojDePedidoDeInforme` de `dominio/relojes.ts`), que cumple la recepción del descargo firmado; la edición del suceso lo recalcula con los demás y no lo descarta. La auditoría y los eventos guardan solo ids y horas: nunca el dato ni su huella.
- Paso a nivel y cruce irregular (misma migración; REQ-SUC-032; reglas en `src/dominio/pasoANivel.ts`, casos de uso en `src/aplicacion/pasoANivel.ts`): `ordenes_de_paso_del_suceso` (una por suceso y orden: `relevamiento`, de Infraestructura, y en un cruce irregular también `cierre`, de Vía y Obras; SO-PE-001 V.3.3.2 a V.3.3.4) y `cierres_de_cruce_del_suceso` (uno por suceso, con la fecha, el cruce de red ferroviaria si estaba relevado y la constancia de escribano del expediente). Las órdenes se emiten cuando el alta, la edición del suceso o el expediente dejan ver un accidente en el paso (por el subtipo o por `pasoANivel`); una reclasificación posterior no las retira. Todas inalterables.
- Plan de respuesta ante emergencias (`db/migraciones/0004-plan-de-respuesta.sql`, T1-33; reglas en `src/dominio/planDeRespuesta.ts`, casos de uso en `src/aplicacion/`): `versiones_del_pre` (cada revisión es una versión numerada por empresa y línea, con fecha, motivo, responsable y vigencia; la comunicación a la CNRT y su constancia se completan una sola vez y lo revisado no cambia), `coordinaciones_del_pre` (una por operador y versión, con constancia; inalterable), `cambios_significativos_del_pre` (abren una revisión pendiente hasta que una versión los nombra en `cambios_atendidos`; inalterables), `simulacros_del_pre` (ramal y km, escenario, participantes, resultados y acciones derivadas con evidencia), `personal_del_pre` (padrón del personal operativo y jerárquico, marcado `reservado`), `capacitaciones_del_pre` (asistentes como legajos, columna `reservado`) y `avisos_del_pre` (los avisos de los relojes, uno por empresa, línea, tipo, estado y referencia). Son registros de toda la línea (`empresa_id` y `linea`) salvo el simulacro, que lleva además `ramal` y `km`. Sin versión propia comunicada rige el PRE del anexo 1 (SO-001 y SO-PE-001). La revisión y el simulacro vencen a los 12 meses del último (o de la toma de posesión) y avisan 30 días antes (configurable); al cerrar el año sale el aviso del personal sin capacitación. Lo corre la tarea `sucesos.relojes-del-plan-de-respuesta` de `crearTareasDeSucesos` (`src/worker.ts`). La tarea mira las empresas y líneas con algún registro del plan y, además, las obligadas que la app pasa en `concesion.obligadasAlPlan` (la concesionaria en cada línea): una línea obligada sin ningún registro también recibe los avisos de revisión y simulacro desde la TdP.
- Avisos, difusión, contactos, recursos y alertas de los relojes de 24 h (`db/migraciones/0009-avisos-contactos-y-recursos.sql`, T1-27; REQ-SUC-003, REQ-SUC-006, REQ-SUC-023 y REQ-SUC-025; reglas en `src/dominio/avisos.ts` y `src/dominio/emergencias.ts`, casos de uso en `src/aplicacion/avisos.ts`, `emergencias.ts`, `hechoRelevante.ts` y `alertasDeRelojes.ts`). `avisos_del_suceso` guarda solo avisos enviados, inalterables: destinatario, canal, hora y la huella SHA-256 del texto (el texto no se guarda), más `validacion_id` si el destino exige validación. La derivación sale del suceso guardado (tipo, gravedad, terceros, víctimas, interrupción, conductor identificado, operador del expediente y hecho relevante sin descartar) y de la jurisdicción del ramal y km que responde `ConsultasDeRed.jurisdiccion` a la fecha del suceso; el personal herido y la pérdida de carga los dice quien consulta o registra. `validaciones_de_difusion` (inalterable): la validación de Seguridad Operacional de un texto (por su huella) para un destino externo que no es una autoridad (ámbitos `operador` y `seguro`; SO-001 IV.3.1.3 y IV.3.1.4); la da un usuario `concesionario` de la empresa del suceso, sin exigirle un cargo (el ADR 0013, Aceptado, opción A, definió los cargos funcionales; exigir uno para esta validación no es de T1-240 y queda como está). Ni la validación ni un aviso a esos destinos aceptan un texto con los datos reservados del suceso (nombre, documento, legajo o contacto de `personas_del_suceso` y de los agentes con pedido de informe): se comparan dentro del caso de uso y nunca salen. `contactos_de_emergencia` y `recursos_de_auxilio`: datos maestros por empresa, línea y ramal, editables con `version`; los contactos de emergencias llevan su provincia (código ISO 3166-2 de red ferroviaria) y, si son de uno solo, departamento y municipio; el centro de control y la guardia legal son del ramal. `alertas_de_reloj_del_suceso`: una por reloj de 24 h y estado. El reloj que ya tiene su alerta «vencido» queda marcado en `relojes_del_suceso.alertado_vencido_en` (`db/migraciones/0024-relojes-de-24-horas-sin-vencidos-alertados.sql`, T1-324): la tarea lo marca en la misma transacción del sublote y sale del índice por cursor de la tarea, así un vencido ya alertado ni se visita; si una edición del suceso lleva su vencimiento al futuro antes de que haya avisado «por vencer», la marca se borra, recibe esa alerta y vuelve a quedar marcado. El descarte del hecho relevante guarda el fundamento en `sucesos.descarte_de_hecho_relevante` y en el reloj; una edición posterior del suceso no lo reabre.
- Inicio de los trabajos y normalización (`db/migraciones/0010-normalizacion.sql`, T1-28; REQ-SUC-004, REQ-SUC-005 y REQ-SUC-033; reglas en `src/dominio/normalizacion.ts`, casos de uso en `src/aplicacion/normalizacion.ts`, rutas en `src/http/normalizacion.ts`). `POST /sucesos/:id/inicio-de-trabajos` guarda `sucesos.inicio_trabajos` una sola vez, en un suceso que interrumpe, y cumple el reloj `restitucion` (técnico 8.3.1), a tiempo o «cumplido tarde». `POST /sucesos/:id/normalizacion` registra `normalizaciones_del_suceso` (una por suceso, inalterable): la hora real (cumple el reloj objetivo `restablecimiento`; contrato 7.6.4.1) y, si el suceso interrumpió, la interrupción desde la hora del suceso hasta la normalización con su duración en minutos (columna generada), que `GET /sucesos/interrupciones-por-ramal` suma por línea y ramal. Solo se normaliza un suceso informado (el dato 8, daños en la vía, está cargado o con «no aplica» fundado), y el accidente que interrumpe necesita antes el inicio de los trabajos (409). Con daños en la vía (`danos_via_m > 0`) exige el número del boletín de precaución de velocidad (dato; los boletines son de BOL en la etapa 2) o la constancia fundada de que no hace falta, nunca los dos (anexo IV 5.2; la base también lo exige); la constancia queda en la auditoría. El suceso pasa a «normalizado».
- Evidencias y personas del suceso (`db/migraciones/0011-evidencias-y-personas.sql`, T1-29; REQ-SUC-010 y REQ-SUC-024; reglas en `src/dominio/evidencias.ts` y `src/dominio/personas.ts`, casos de uso en `src/aplicacion/evidencias.ts` y `src/aplicacion/personas.ts`, rutas en `src/http/evidencias.ts`). Cada evidencia se sube a `@crm/archivos` (bloqueo de objetos en modo compliance, una sola escritura por clave `sucesos/<suceso>/evidencias/<evidencia>.<ext>`) antes de abrir la transacción, y `evidencias_del_suceso` guarda su clave, su versión, su huella SHA-256, el autor (identificador, por omisión quien la carga), la hora de captura con su origen (`dispositivo` o `declarada`) y la hora de carga; la fila no se modifica ni se borra (0003). La verificación del expediente lee cada evidencia del almacén y recalcula su SHA-256, recalcula la huella de cada versión de los documentos y la compara con la de sus firmas, marca cada una `integra`, `alterada` o `faltante` y queda en la auditoría con cantidades y los ids de lo que no está íntegro. `personas_del_suceso` suma el domicilio y los roles `conductor_vehiculo` y `socorrista`: testigos, víctimas, conductores de vehículos, quien socorrió y personal lesionado se cargan con nombre, documento, legajo, domicilio, contacto y lesiones, pero solo se escriben y se cuentan.
- Evidencias acotadas (`db/migraciones/0022-cargas-de-evidencia.sql`, T1-129; REQ-SUC-010). Antes de subir, la carga valida el archivo (tipo, firma y la opción `tamanoMaximoDeArchivo` del módulo, en bytes; 50 MiB por omisión, el de `ARCHIVOS_TAMANO_MAXIMO_MB`; la API se la pasa desde `configuracion.archivos.tamanoMaximo` en T1-136) y confirma la intención de carga en `cargas_de_evidencia` (el id que va a tener la evidencia, la clave, el tipo, el tamaño, la huella calculada, quién y cuándo; inalterable). Una intención sin evidencia con su id es un archivo huérfano: la lista `cargasHuerfanas` (para quien concilie). Las intenciones cuentan para el límite de cada usuario en cada suceso (`limitesDeEvidencias` del módulo, `LIMITES_DE_EVIDENCIAS` por omisión: 30 cargas cada 10 minutos y 1000 en total; 429 `demasiadas-cargas-de-evidencia` o `tope-de-cargas-del-suceso`), contado con un candado de transacción por usuario y suceso. El `bodyLimit` de las dos rutas que cargan evidencias es el tamaño máximo en base64 (4/3) más 64 KiB. La verificación del expediente no retiene una conexión del pool mientras lee el almacén: en una transacción corta toma el candado del suceso, una fila de `verificaciones_del_expediente` con vencimiento (30 minutos por omisión; 409 `verificacion-en-curso` si ya hay otra), controla el tope de archivos (2000) y de bytes (10 GiB: las evidencias con el `tamano` guardado y cada versión de documento con archivo con `tamanoMaximoDeArchivo`, porque no guarda su tamaño) (422 `verificacion-excede-tope`) y lee las evidencias, versiones y firmas; lee el almacén de a un archivo fuera de toda transacción, renovando el candado cuando pasó un tercio del vencimiento; y en otra transacción corta comprueba que el candado siga siendo suyo (si venció, 409 `verificacion-vencida` sin auditar), audita y lo suelta. La auditoría del resultado queda siempre: cantidades, no íntegros por estado y los ids de los primeros no íntegros (hasta 1000 y lo que entre en el límite de la auditoría, con `noIntegrasTruncada`). Cada proceso verifica hasta 4 expedientes a la vez y 2 por usuario (`verificacionesSimultaneas` y `verificacionesPorUsuario`; 429 `demasiadas-verificaciones`). `GET /sucesos/:id/evidencias` con un `despuesDe` que no es una evidencia del suceso responde 400 `cursor-invalido`. La auditoría del alta de una evidencia guarda el largo del nombre del archivo y de la descripción, no su texto.
- Conciliación de las cargas de evidencia (`db/migraciones/0025-conciliaciones-de-cargas-de-evidencia.sql`, T1-334; REQ-SUC-010; técnico 8.3.4; ADR 0015 y 0017; caso de uso `conciliarCargasDeEvidencia` en `src/aplicacion/conciliacionDeCargasDeEvidencia.ts`). La tarea `sucesos.conciliar-cargas-de-evidencia` (`crearTareaDeConciliarCargasDeEvidencia({ almacen, reloj? })` de `src/worker.ts`, cada hora en el minuto 44, hora de Buenos Aires; exige un almacén con `consultar` y si no lanza `ConfiguracionInvalida` al armarse; registrarla en `apps/worker` es otra tarea) toma las cargas sin evidencia y sin marca iniciadas hace más de una hora (`ANTIGUEDAD_MINIMA_DE_UNA_CARGA_MS`), hasta 500 por corrida, cada una en su transacción con `for update skip locked`, y consulta su clave en el almacén. Deja una marca por carga en `conciliaciones_de_cargas_de_evidencia` (la carga es inalterable), auditada con el actor `sistema:sucesos.conciliar-cargas-de-evidencia` sobre `sucesos.carga-de-evidencia/<id>` en la misma transacción: `huerfana` si el archivo está y ninguna evidencia lo nombra, con la versión y la huella encontradas (motivo `sin-evidencia`, `otra-huella` si no es la de la intención, o `archivo-sin-huella`, sin versión ni huella, si el objeto no trae el metadato de `subir`); `fallida` (`archivo-ausente`) si no está; `asentada` (`evidencia-registrada`) si la evidencia apareció mientras se consultaba. Un error del almacén la deja pendiente para la próxima corrida, con un log sin contenido. `huerfana` y `asentada` son finales; las marcas son inalterables (salvo extender `conservar_hasta`, que es el de la carga, y la corrección de una `fallida` que se describe abajo) y la clave primaria es la carga: dos corridas no la marcan dos veces. Nunca se borra ni se pisa nada en el almacén. La transacción de la evidencia (`registrarEvidencia`) bloquea su carga antes de insertarla: si ya está marcada (la subida tardó más que la antigüedad mínima), responde 409 `carga-conciliada`. Si la marca es `fallida` (la conciliación vio la clave vacía mientras el PUT seguía en curso) y el archivo llegó, antes de responder la corrige a `huerfana` con motivo `subida-tardia` y la versión y la huella guardadas, auditada con el actor del usuario: el archivo queda en el almacén y la marca no lo niega. La marca sale en la exportación con las tablas hijas del suceso. `cargasHuerfanas` sigue listando las cargas sin evidencia, marcadas o no.
- Investigación, medidas correctivas y cierre (`db/migraciones/0012-investigacion-y-medidas.sql`, T1-30; REQ-SUC-009 y REQ-SUC-013; reglas en `src/dominio/investigacion.ts`, casos de uso en `src/aplicacion/investigacion.ts` y `src/aplicacion/medidas.ts`, rutas en `src/http/investigacion.ts`). `informes_de_investigacion` (uno por suceso): causas (arreglo de textos), conclusiones y, si no hacen falta medidas, el fundamento; se completa con `version` hasta firmarlo y firmado guarda quién, cuándo y la huella SHA-256 de lo firmado (causas, conclusiones, fundamento y cronograma), y la base no deja cambiarlo ni firmarlo sin causa o sin medidas ni fundamento (técnico 8.3.3 y 8.3.4; contrato 7.6.4.2 y 7.6.4.3). Lo firma un usuario `concesionario` de la empresa del suceso, como las firmas del expediente (qué cargo lo firma no lo define el ADR 0013: sigue sin exigir cargo). `medidas_del_suceso` (0003) suma `informe_id` (las de origen «investigación», y solo ellas, son el cronograma del informe: se suman mientras no está firmado) y `version`; las de la CNRT, la JST u otra autoridad (nombrada) se registran en cualquier momento, también con el suceso cerrado. Lo pedido (origen, autoridad, descripción, responsable, vencimiento) no cambia y el estado solo avanza: «cumplida» con evidencia adjunta (`evidencias_del_suceso.medida_id`, cargada por `POST /sucesos/medidas/:id/evidencias` como toda evidencia) y «verificada» con la evaluación de eficacia (técnico 8.3.5; contrato 7.6.4.4); la base lo exige también. Una medida que no resultó eficaz no se verifica: se registra otra. `alertas_de_medida`: una por medida vencida sin cumplir (vence al terminar el día de su vencimiento, hora argentina), la deja la tarea `sucesos.medidas-vencidas` (`crearTareaDeMedidasVencidas` de `src/worker.ts`). El suceso se cierra (`sucesos.cerrado_en` y `cerrado_por`) solo normalizado, con el informe firmado y el expediente presentado y completo para el cierre (`faltantesDelExpediente(…, "cierre")`); cerrado no cambia más (la base lo rechaza, salvo extender la conservación).
- Daños de terceros y arrollamientos (`db/migraciones/0013-danos-y-arrollamientos.sql`, T1-31; REQ-SUC-026 y REQ-SUC-027; reglas en `src/dominio/danos.ts`, casos de uso en `src/aplicacion/danos.ts` y `src/aplicacion/arrollamientos.ts`, rutas en `src/http/danos.ts`). `danos_de_terceros` (uno por suceso, solo con terceros; contrato 9.3.3 a 9.3.5): la descripción, la reconstrucción (pendiente → en curso → cerrada, solo avanza, cada paso con su hora) y la firma de la planilla SO-PE-001/04 (inicio y fin de los trabajos, quién, cuándo y la huella SHA-256 de lo firmado); firmada no cambia, y la reconstrucción se cierra solo con la planilla firmada y algún bien. `bienes_afectados_del_dano`: tipo, descripción, ramal y km (sin ramal, el del suceso; otro ramal pasa por `exigir`); no se suman con la reconstrucción cerrada. `costos_del_dano`: los renglones de la /04 por área (`infraestructura`, `transporte_y_up`, `material_rodante`, `personal`, `costos_indirectos`) con rubro, cantidad (tres decimales), unidad, precio unitario y total al centavo (la cuenta la hace `totalDelCosto` en enteros y la base la comprueba); no se suman con la planilla firmada. La firma un usuario `concesionario` de la empresa del suceso que ocupa el cargo `jefe_up` en la línea y el ramal del suceso (T1-240; SO-PE-001 V.1.6 a V.1.10 y V.3.7; ADR 0013, Aceptado, opción A: `validarQuienFirma("jefe_up", …)` de `dominio/expediente.ts`); si no, 403 sin escribir nada. La firma guarda en `cargo_ocupado` (`db/migraciones/0027-planilla-de-costos-con-cargo-ocupado.sql`) el cargo más específico que ocupaba (`jefe_up`, `jefe_up@linea` o `jefe_up@linea/ramal`); la lectura lo devuelve en `planilla.cargoOcupado` y la auditoría de la firma (`firmar`) suma `cargo`, `cargoOcupado` y `firmadoPor`. El evento `sucesos.planilla-de-costos-firmada` no cambia. La base exige el cargo al firmar (trigger `planilla_de_costos_con_cargo`, en la transición a firmada), que sea `jefe_up` y solo con la planilla firmada (CHECK de forma), y que firmada no cambie; las planillas firmadas antes de T1-240 quedan con el cargo nulo y se siguen actualizando (la reconstrucción, la conservación). El suceso cerrado no impide seguir la reconstrucción. `arrollamientos_del_suceso` (uno por suceso; CCT LF art. 34): una colisión con persona (`esArrollamiento`) con el legajo del conductor cargado («Interpretación: validar con el asesor»: identificado es con legajo); apunta a la fila del conductor en `personas_del_suceso` sin copiar el legajo. Lo registran el alta y la edición del suceso, o `POST /sucesos/:id/arrollamiento` en uno cargado antes; registrado, el legajo del conductor de ese suceso no cambia (409). Bienes, costos y arrollamientos son inalterables.
- Convenios con el operador de pasajeros y demandas (`db/migraciones/0014-convenios-de-pasajeros.sql`, T1-32; REQ-SUC-028 y REQ-SUC-029; catálogo y reglas en `src/dominio/convenios.ts`, casos de uso en `src/aplicacion/convenios.ts`, rutas en `src/http/convenios.ts`). El catálogo de convenios del anexo 4 de los PBCP vive en el dominio (Acuerdo Marco SOFSE–BCyL 2014, Retiro–Rufino, Cabred–Rufino, Córdoba 2014, Salta 2025, Chaco 2025 y Garupá–Encarnación), cada uno con sus líneas, su norma y el plazo y el calendario del aviso de demandas: 48 h corridas o 2 días hábiles administrativos («Interpretación: validar con el asesor»: los «dos (2) días» sin calificar del Acuerdo Marco y de Córdoba se cuentan como 48 h corridas). `vinculos_con_convenio` (uno por suceso, inalterable): el convenio, que tiene que regir en la línea del suceso, y el tren de pasajeros. `demandas_del_suceso`: tipo (demanda o reclamo), referencia (número de expediente o reclamo, sin datos personales), recepción y el plazo del convenio copiado al registrarla; el aviso (envío, medio fehaciente, destinatario, nombre y SHA-256 de la copia adjunta, referencia y SHA-256 de la constancia) se completa una sola vez y entero, y después nada cambia. Cada demanda abre el reloj `demanda:<id>` en `relojes_del_suceso` con `relojDeDemanda` de `dominio/relojes.ts`; lo cumple el aviso a la hora del envío, y la edición del suceso lo recalcula sin descartarlo. El vínculo, la demanda y el aviso guardan `registrado_en` con el reloj de la aplicación: es lo que corta la estadística.
- Comunicaciones con constancia (`db/migraciones/0016-comunicaciones-con-constancia.sql`, T1-73; REQ-SUC-006, REQ-SUC-026 y REQ-SUC-028; reglas y textos en `src/dominio/comunicaciones.ts`, casos de uso en `src/aplicacion/comunicaciones.ts`, rutas en `src/http/comunicaciones.ts`). Cada envío guarda en `comunicaciones_del_suceso` una fila por destino con `destino` y `papel` (destinatario o copia; columnas de 0016), destinatario, canal, asunto, el texto enviado, su huella SHA-256, la hora y la constancia de recepción si se tiene; una sola por suceso, tipo y destino, y lo enviado no cambia. El hecho relevante va al Concedente y a la CNRT y cumple el reloj `hecho_relevante`; el arrollamiento, al registro de la CNRT y a la ART; el informe a pasajeros, a la CNRT con copia al operador del convenio. Tampoco cambian quién ni cuándo registró el envío (`registrado_por`, `registrado_en`; 0028).
- Constancias y cumplimientos (`db/migraciones/0028-constancias-de-comunicacion-y-cumplimientos.sql`, T1-172; REQ-SUC-006; contrato 24.3.1): `constancias_de_comunicacion` asocia a cada envío (una fila de `comunicaciones_del_suceso`) la evidencia del suceso con su huella que lo prueba (el acuse, la respuesta o el comprobante del canal), en el envío (`momento: envio`) o después (`posterior`); la evidencia tiene que estar cargada antes de (o al) asociarla y no más de 15 minutos (`MARGEN_DE_REGISTRO_MS`, el margen de carga y de reloj) antes de la hora declarada del envío, porque nada anterior al envío lo prueba (422; `cargadaAntesDelEnvio`); las claves foráneas compuestas exigen que la evidencia y la comunicación sean del mismo suceso, y una evidencia va una vez por comunicación. `cumplimientos_de_reloj` guarda cada cumplimiento del reloj por una comunicación, con su hora, su motivo (`envio`, `envio_retroactivo_sin_constancia`, `envio_retroactivo_a_validar`, `constancia_asociada_a_validar` o, en filas anteriores a 0029, `constancia_asociada`), quién y cuándo; el reloj tiene el vigente y el anterior no se borra; el estado de situación a un corte (REQ-SUC-034) toma, de un reloj con historial, el último cumplimiento registrado hasta el corte, y lo da «a validar» si ese último lo dejó a validar. Las dos son inalterables y salen en la exportación como hijas del suceso. Cumplimiento a validar (`db/migraciones/0029-cumplimiento-a-validar.sql`, revisión de la PR #384): `relojes_del_suceso.a_validar_en` guarda la hora declarada de un envío retroactivo con la evidencia de cada destino, si la hora declarada cae en plazo y la del registro no (vencimiento inclusivo; con el registro en plazo, o con la declarada también fuera de plazo, cumple a la hora del registro), que el sistema no puede dar por probada (la evidencia puede haberse subido hoy); el reloj guarda como `cumplido_en` el cumplimiento comprobado (la hora del registro), así deja de correr y no alerta, y la base exige que un reloj a validar esté cumplido. Validarlo (aprobar o rechazar, otro usuario, auditado) es una tarea de seguimiento.
- Parte diario y registro semestral (`db/migraciones/0015-parte-y-registro.sql`, T1-36; REQ-SUC-018 y REQ-SUC-014; reglas en `src/dominio/parteYRegistro.ts`, casos de uso en `src/aplicacion/parteYRegistro.ts` y `src/aplicacion/alertasDeRemision.ts`, rutas en `src/http/parteYRegistro.ts`). El contenido no se guarda: lo arma la consulta. El parte del día D (SO-PE-001 V.1.5, V.1.12 y formulario /01) tiene los accidentes e incidencias ocurridos en D, los anteriores todavía abiertos al empezar D (sin cerrar), sus ampliaciones (inicio de los trabajos, normalización, expediente presentado, informe firmado, medida cumplida o verificada y cierre con hora en D) y los cortes de vía vigentes al terminar D (sucesos que interrumpen, sin normalizar, con los minutos de interrupción hasta el corte); llega hasta el fin de D o, si D es hoy, hasta ahora. El registro de un semestre (técnico 8.4.1; contrato 7.6.5.1) cuenta los semestres desde la TdP (`semestreDeLaConcesion`, sin huecos) y, a una fecha de corte, trae los accidentes e incidencias ocurridos en el semestre y registrados hasta el corte con los siete campos: fecha, lugar, tipología, causas presuntas (las del informe de investigación firmado hasta el corte), consecuencias, medidas adoptadas (cumplidas hasta el corte) e informe conjunto (la versión del informe conjunto final firmada por el concesionario y el operador hasta el corte), con la huella SHA-256 del contenido. Nunca entra lo del SGSO. Limitación: los datos del suceso que cambia una edición posterior al corte (las consecuencias) se leen como están; el archivo emitido con su huella, de T1-72, es lo que queda fijo. `envios_a_la_cnrt` (inalterable): que el parte de un día o el registro de un semestre se remitió, con la hora; lo escribe el envío con constancia de T1-72. `alertas_de_remision` (inalterable, una por empresa, línea, documento, período y estado): el parte del día D vence al terminar D+1 («Interpretación: validar con el asesor») y, sin envío, deja la alerta `sin_enviar` (tarea `sucesos.partes-diarios-sin-enviar`, `crearTareaDePartesSinEnviar`, que mira los últimos 7 días); el registro de cada semestre cerrado vence a los `concesion.registroSemestral.diasParaRemitir` días corridos del cierre (30 por omisión) y avisa `avisoDiasAntes` días antes (10 por omisión) por vencer y al vencer, salvo que se haya remitido (tarea `sucesos.remision-del-registro-semestral`, `crearTareaDeRemisionDelRegistro`). Las dos miran las empresas y líneas obligadas (`concesion.obligadasAlPlan`: la concesionaria en cada línea, que es quien remite) y las que ya enviaron algo; un operador o un subcontratista que carga sucesos no remite.
- La ubicación es siempre ramal y km; las coordenadas se derivan (`plataforma/red`).
- Los datos personales reservados (testigos, víctimas, legajos de salud; Ley 25.326) van en `personas_del_suceso` (comentario `reservado`, fuera de la exportación general; el conductor y el jefe de tren también), nunca en el suceso, y nunca salen en un evento salvo en una ruta declarada en `reservados`.

## Eventos que publica

Cada evento se publica con `publicar(trx, { tipo, version, datos, reservados })` de `@crm/eventos`, dentro de la transacción del caso de uso. El nombre sigue la regla de la plataforma (`<modulo>.<hecho>`, minúsculas y guiones); las tareas del plan que lo citan con guion bajo (`sucesos.suceso_registrado`) se refieren a estos mismos eventos. Los tipos de TypeScript están en `src/contratos.ts` (`EVENTOS_DE_SUCESOS`). Un suscriptor de otro módulo valida los datos con su propio esquema y tolera campos de más (ADR 0009 §3); un cambio incompatible sube la versión y convive con la anterior hasta que todos los suscriptores migran.

Salvo que se diga otra cosa, ningún evento lleva datos personales: las víctimas van como cantidades y nunca hay nombres, documentos ni contactos de testigos, víctimas o personal.

Todas las fechas van en ISO 8601 con zona horaria. `km` es un número con tres decimales.

### Campos comunes del recurso

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `sucesoId` | string | Id del suceso |
| `numero` | string | Número visible del suceso (boletín, parte) |
| `empresaId` | string | Empresa dueña del registro (autorización por recurso, contrato 7.2.10.2) |
| `linea` | string | Línea |
| `ramal` | string | Ramal |
| `km` | number | Kilómetro |

### `sucesos.suceso-registrado` · versión 1

Lo publica el alta (T1-22). Lo usan el boletín de novedades (BOL, REQ-SUC-003), el parte diario y los módulos que reaccionan a un suceso (ambiente, T1-52). Datos: los campos comunes más la foto del suceso:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `estado` | `registrado` \| `informado` \| `normalizado` \| `en_investigacion` \| `cerrado` | Estado del suceso |
| `clase` | `accidente` \| `incidente` | Técnico 2.1.1.1 y 2.1.1.9 |
| `categoria` | `colision` \| `semicolision` \| `descarrilamiento` \| `suicida` \| `incendio_derrame` \| `danos_humanos` \| `otros` \| `incidencia` | Uno de los siete tipos de accidente o la incidencia operacional |
| `subtipo` | string \| null | Subtipo del catálogo (`src/dominio/catalogos.ts`) |
| `gravedad` | `accidente_grave` \| `accidente_leve` \| `incidente_grave` \| `incidente` | Escala de SO-001 III.1.3 y III.2 |
| `registro` | `accidentes` \| `incidencias` \| `sgso` | Registro al que va |
| `horaSuceso` | string | Hora del suceso |
| `horaConocimiento` | string | Hora en que lo supo el centro de control |
| `conTerceros` | boolean | Involucra a terceros |
| `victimas` | `{ fatales, heridosGraves, heridosLeves }` (enteros) | Cantidades, sin identidades |
| `interrumpe` | boolean | Interrumpe la circulación |
| `afectaViaPrincipal` | boolean \| null | Dato 6 del aviso; null si todavía no se sabe |
| `fueraDeLaConcesion` | boolean | La ubicación cae fuera de la concesión a la fecha del suceso (según red ferroviaria, REQ-RED-001) |
| `marcas` | `{ incendio, derrame, danoAmbiental }` (booleanos) | Marcas del suceso; las usan ambiente y el boletín |
| `datosFaltantes` | string[] | Ids de los once datos mínimos que faltan (`fecha_hora`, `tren`, `conductor`, `origen_destino`, `lugar`, `via_principal`, `magnitud`, `danos_via`, `clima`, `acceso_vehicular`, `otros_datos`) |
| `motivosDeHechoRelevante` | string[] | Motivos sugeridos de hecho relevante (contrato 24.3.1) |

Reservados: ninguno.

### `sucesos.suceso-actualizado` · versión 1

Lo publica cada cambio del suceso (edición, paso a informado, reclasificación). Lo usan el boletín (ampliación) y los mismos suscriptores del alta. Datos: la misma foto de `sucesos.suceso-registrado`, ya con el cambio, más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `cambios` | string[] | Campos del suceso que cambiaron (de la foto o de los once datos del aviso; `conductor` y `jefeTren` solo por nombre de campo, nunca con su valor) |

Reservados: ninguno.

### `sucesos.suceso-normalizado` · versión 1

Lo publica la normalización (T1-28, `POST /sucesos/:id/normalizacion`), junto con `sucesos.suceso-actualizado` (`cambios: ["estado", "normalizadoEn"]`; el inicio de los trabajos publica `cambios: ["inicioTrabajos"]`). Lo usan el boletín (normalización) y el aviso de fin de interrupción. Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `normalizadoEn` | string | Cuándo se restableció la circulación |
| `interrupcion` | `{ inicio, fin }` \| null | Inicio y fin reales de la interrupción, si la hubo |
| `boletinDePrecaucion` | string \| null | Número del boletín de precaución de velocidad por los daños en la vía (anexo IV 5.2), o null si no hizo falta; la constancia fundada no viaja |

Reservados: ninguno.

### `sucesos.cruce-irregular-cerrado` · versión 1

Lo publica el cierre de un cruce irregular después de un accidente (T1-25, `POST /sucesos/:id/paso-a-nivel/cierre`; SO-PE-001 V.3.3.4: Vía y Obras lo cierra con constancia de escribano), una sola vez por suceso. Lo escucha red ferroviaria para dar de baja el cruce (T1-41, REQ-RED-014), suscrita por el nombre y sin importar este paquete. Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `cruceId` | string \| null | Id del cruce en red ferroviaria si estaba relevado; si no, vale el ramal y km. Desde T1-118, validado antes de publicar: un PaN vigente el día del cierre en la línea, el ramal y el mismo km del suceso |
| `cerradoEn` | string | Cuándo se cerró |
| `actaDeCierre` | string \| null | Referencia del acta del escribano: el id del documento `constancia_escribano` del expediente, que el cierre exige (desde T1-25 siempre está) |

Reservados: ninguno.

### `sucesos.no-conformidad-registrada` · versión 1

Lo publica el registro de una no conformidad o deficiencia de seguridad (REQ-SUC-002): no entra al registro de incidencias y va al SGSO. Datos: los campos comunes salvo `numero` (no es un suceso numerado), más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `tipo` | `no_conformidad` \| `deficiencia_seguridad` | SO-001 III.2 |
| `gravedad` | `incidente_grave` \| `incidente` | Un no conforme crítico es un incidente grave |
| `categoria` | `incidencia` | Siempre la incidencia operacional |
| `subtipo` | string \| null | Subtipo del catálogo |
| `detectadaEn` | string | Cuándo se detectó |

Reservados: ninguno.

### `sucesos.arrollamiento-registrado` · versión 1

Lo publica un suceso de colisión con persona con el conductor identificado por su legajo (T1-31, REQ-SUC-026), una sola vez por suceso: el alta, la edición que lo deja ver o `POST /sucesos/:id/arrollamiento`. Abre el seguimiento del conductor en el módulo de personal (evaluación psicofísica y entrevistas mensuales; CCT LF art. 34). Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `horaSuceso` | string | Hora del suceso |
| `conductor` | `{ legajo }` | Legajo del conductor |

Reservados: `conductor`. Los handlers internos lo reciben; una entrega externa (webhook) nunca.

### `sucesos.version-del-pre-registrada` · versión 1

Lo publica el alta de una versión del PRE: cada revisión (REQ-SUC-020; contrato 7.6.2.3). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `versionId` | string | Id de la versión |
| `empresaId`, `linea` | string | Empresa y línea del PRE |
| `numero` | integer | 1, 2, 3… por empresa y línea |
| `revisadaEl`, `vigenteDesde` | string | `AAAA-MM-DD` |
| `motivo`, `responsable` | string | De la revisión |
| `cambiosAtendidos` | string[] | Cambios significativos que la revisión atiende |

Reservados: ninguno.

### `sucesos.version-del-pre-comunicada` · versión 1

Lo publica la comunicación de una versión a la CNRT (REQ-SUC-019; contrato 7.6.2.1): desde ahí puede regir. Datos: `versionId`, `empresaId`, `linea`, `numero`, `comunicadaEl` y `vigenteDesde` (`AAAA-MM-DD`). Reservados: ninguno.

### `sucesos.coordinacion-del-pre-registrada` · versión 1

Lo publica la coordinación de una versión con un operador (REQ-SUC-019; contrato 7.6.2.2). Datos: `versionId`, `coordinacionId`, `empresaId`, `linea`, `operador` y `coordinadaEl`. Reservados: ninguno.

### `sucesos.cambio-significativo-registrado` · versión 1

Lo publica el registro de un cambio significativo en la infraestructura o la operación, que abre una revisión pendiente del PRE (REQ-SUC-020; técnico 8.1.4). Datos: `cambioId`, `empresaId`, `linea`, `tipo` (`infraestructura` \| `operacion`) y `ocurridoEl`. Reservados: ninguno.

### `sucesos.simulacro-registrado` · versión 1

Lo publica el alta de un simulacro (REQ-SUC-021; contrato 7.6.2.4). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `simulacroId` | string | Id del simulacro |
| `empresaId`, `linea`, `ramal` | string | Empresa y ubicación |
| `km` | number | Kilómetro |
| `fecha` | string | `AAAA-MM-DD` |
| `escenario` | string | Lo que se simuló |
| `participantes` | `{ tipo, nombre }[]` | Operadores, organismos o personal propio, como empresas u organismos, nunca personas |
| `accionesPendientes` | integer | Acciones derivadas sin cumplir |
| `version` | integer | Versión del registro |

Reservados: ninguno.

### `sucesos.simulacro-actualizado` · versión 1

Lo publica cada edición de un simulacro. Datos: los de `sucesos.simulacro-registrado` más `cambios` (campos que cambiaron). Reservados: ninguno.

### `sucesos.personal-del-pre-actualizado` · versión 1

Lo publican el alta y cada cambio del padrón del personal alcanzado por la capacitación (REQ-SUC-022). Sin legajo ni nombre. Datos: `personalId`, `empresaId`, `linea`, `categoria` (`operativo` \| `jerarquico`), `activo` y `version`. Reservados: ninguno.

### `sucesos.capacitacion-registrada` · versión 1

Lo publica el alta de una capacitación en el PRE (REQ-SUC-022; técnico 8.1.7 inc. 3). Los asistentes van como cantidad, nunca sus legajos. Datos: `capacitacionId`, `empresaId`, `linea`, `fecha`, `contenido`, `instructor`, `cantidadDeAsistentes` y `version`. Reservados: ninguno.

### `sucesos.capacitacion-actualizada` · versión 1

Lo publica cada edición de una capacitación. Datos: los de `sucesos.capacitacion-registrada` más `cambios`. Reservados: ninguno.

### `sucesos.alerta-del-pre` · versión 1

Lo publica la tarea programada de los relojes del plan, una sola vez por empresa, línea, tipo, estado y referencia: revisión anual o simulacro por vencer o vencidos (REQ-SUC-020 y REQ-SUC-021) y, cerrado el año calendario, personal sin capacitación (REQ-SUC-022). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `empresaId`, `linea` | string | Empresa y línea |
| `tipo` | `revision` \| `simulacro` \| `capacitacion` | Qué reloj |
| `estado` | `por_vencer` \| `vencido` \| `sin_capacitacion` | Estado que se avisa |
| `vence` | string \| null | Vencimiento del reloj (revisión y simulacro) |
| `anio` | integer \| null | Año cerrado (capacitación) |
| `sinCapacitacion` | integer \| null | Cuántas personas no tuvieron capacitación ese año; la lista sale de `GET /sucesos/plan-de-respuesta/capacitaciones/faltantes` |

Reservados: ninguno.

### `sucesos.expediente-abierto` · versión 1

Lo publica la apertura del expediente del suceso (T1-24, REQ-SUC-008). Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `expedienteId` | string | Id del expediente |
| `conOperador` | boolean | Involucra un tren de un operador: exige el acta conjunta (REQ-SUC-011) |
| `conDanos` | boolean | Hubo daños: con terceros o corte de vía, exige la planilla /04 |
| `pasoANivel` | `regular` \| `cruce_irregular` \| null | Paso a nivel o cruce irregular (SO-PE-001 V.3.3) |
| `empresaOperadora` | string \| null | Empresa operadora del tren: solo un usuario suyo firma por el operador (SO-PE-001 V.5) |
| `version` | integer | Versión del expediente |

Reservados: ninguno.

### `sucesos.expediente-actualizado` · versión 1

Lo publica un cambio de los datos del expediente antes de presentarlo. Datos: los de `sucesos.expediente-abierto` más `cambios` (string[]: `conOperador`, `conDanos`, `pasoANivel`, `empresaOperadora`). Reservados: ninguno.

### `sucesos.expediente-presentado` · versión 1

Lo publica la presentación del expediente completo a Seguridad Operacional (técnico 8.3.2 y 8.3.3; REQ-SUC-008 y REQ-SUC-011), que cumple el reloj de 5 días hábiles. Datos: los campos comunes más `expedienteId`, `presentadoEn`, `vence` (string \| null: vencimiento del reloj) y `enPlazo` (boolean). Reservados: ninguno.

### `sucesos.documento-registrado` · versión 1

Lo publica el alta de un documento del expediente con su versión 1. Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `documentoId` | string | Id del documento |
| `tipo` | string | `TipoDeDocumento` de `src/dominio/expediente.ts` |
| `reservado` | boolean | El informe /03 y la denuncia: con datos personales (Ley 25.326) |
| `versionId` | string | Id de la versión |
| `version` | integer | Número de la versión (1 en el alta) |

Nunca lleva el contenido, el motivo ni la huella de la versión: la de un contenido chico se recupera probando candidatos. Reservados: ninguno.

### `sucesos.documento-corregido` · versión 1

Lo publica una corrección: la versión siguiente del documento, que se vuelve a firmar. Datos: los de `sucesos.documento-registrado`, con la versión nueva. Reservados: ninguno.

### `sucesos.documento-firmado` · versión 1

Lo publica cada firma de la versión vigente de un documento. Datos: los de `sucesos.documento-registrado` (con la versión firmada) más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `firmaId` | string | Id de la firma |
| `firmante` | string | Quién firma según el formulario: `jefe_via_y_obras`, `jefe_transporte`, `jefe_mecanica`, `jefe_up`, `referente_so`, `concesionario` u `operador` |
| `cargo` | string | El cargo funcional de `@crm/identidad` que firma (ADR 0013): el mismo nombre que `firmante`, salvo `responsable_concesionario` y `responsable_operador` |
| `cargoOcupado` | string | El cargo como lo ocupaba quien firmó: `cargo`, `cargo@linea` o `cargo@linea/ramal` |
| `firmadoPor` | string | Quién lo ocupaba: el actor que firmó (`usuario:<id>`) |

`cargo`, `cargoOcupado` y `firmadoPor` se sumaron en T1-91 sin cambiar la versión (solo agregan campos). La auditoría de la firma (`firmar`, recurso `sucesos.firma/<id>`) guarda lo mismo. Reservados: ninguno.

### `sucesos.evidencia-registrada` · versión 1

Lo publica cada evidencia cargada (T1-29, REQ-SUC-010; técnico 8.3.4): el archivo ya está en el almacén con bloqueo de objetos. Datos: los campos comunes más `evidenciaId`, `huella` (SHA-256 del archivo), `tipo` (tipo MIME), `capturadaEn` y `cargadaEn` (ISO 8601). Nunca el archivo, su nombre ni su descripción. Reservados: ninguno.

### `sucesos.persona-registrada` · versión 1

Lo publica cada testigo, víctima, conductor de un vehículo, persona que socorrió o personal lesionado que se carga en el suceso (T1-29, REQ-SUC-024; SO-PE-001 V.3.3.5 a V.3.3.8). Datos: los campos comunes más `personaId` y `rol` (`testigo`, `victima`, `conductor_vehiculo`, `socorrista` o `personal`). Nunca el nombre, el documento, el domicilio, el contacto ni las lesiones. Reservados: ninguno.

### `sucesos.pedido-de-informe-notificado` · versión 1

Lo publica el registro de un pedido de informe notificado a un agente (T1-25, REQ-SUC-007; SO-PE-001 V.3.4 y formulario /06): abre su reloj de 48 h. Datos: los campos comunes más `pedidoId`, `notificadoEn` y `vence` (ISO 8601). Nunca el agente, lo que se le pregunta ni la huella. Reservados: ninguno.

### `sucesos.descargo-recibido` · versión 1

Lo publica el registro del descargo firmado del agente (formulario /07), que cumple el reloj de su pedido. Datos: los campos comunes más `pedidoId`, `descargoId`, `recibidoEn`, `vence` (ISO 8601) y `enPlazo` (boolean). Nunca el contenido ni la huella. Reservados: ninguno.

### `sucesos.orden-de-paso-a-nivel-emitida` · versión 1

Lo publica un accidente en un paso a nivel o un cruce irregular (T1-25, REQ-SUC-032; SO-PE-001 V.3.3.2 a V.3.3.4), una sola vez por suceso y orden: abre la orden de trabajo en mantenimiento. Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `ordenId` | string | Id de la orden |
| `orden` | `relevamiento` \| `cierre` | Relevar el paso y corregir sus deficiencias, o cerrar el cruce irregular |
| `area` | `infraestructura` \| `via_y_obras` | Quién la cumple |
| `pasoANivel` | `regular` \| `cruce_irregular` \| null | Lo que registró el expediente; null si solo lo dice el subtipo del suceso |
| `horaSuceso` | string | Hora del suceso |
| `norma` | string | Artículo del SO-PE-001 |

Reservados: ninguno.

### `sucesos.aviso-registrado` · versión 1

Lo publica cada aviso enviado que deriva el suceso (T1-27, REQ-SUC-003; SO-PE-001 V.1.3 y V.2). Lo usa el boletín de novedades (BOL, etapa 2). Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `avisoId` | string | Id del aviso |
| `tipo` | `derivacion` \| `interrupcion` \| `seguro` \| `arrollamiento` \| `informe_pasajeros` | Tipo del aviso (`src/dominio/derivacion.ts`) |
| `destino` | string | Destino de la derivación (`DESTINOS`: `policia`, `gpl`, `operadores_ramal`…) |
| `ambito` | `interno` \| `emergencias` \| `autoridad` \| `operador` \| `seguro` | Ámbito del destino |
| `canal` | `telefono` \| `radio` \| `correo_electronico` \| `mensajeria` \| `presencial` \| `nota` | Por dónde salió |
| `enviadoEn` | string | Cuándo salió |
| `obligatorio` | boolean | Obligatorio o sugerido según lo que se encuentre en el lugar |
| `validado` | boolean | Citó la validación de Seguridad Operacional (destino externo que no es autoridad, REQ-SUC-025) |

Nunca lleva el destinatario, el texto ni su huella (SO-001 IV.3.1.3). Reservados: ninguno.

### `sucesos.difusion-validada` · versión 1

Lo publica la validación de Seguridad Operacional de un texto para un destino externo que no es una autoridad (T1-27, REQ-SUC-025; SO-001 IV.3.1.3 y IV.3.1.4). Datos: los campos comunes más `validacionId`, `destino` y `validadaEn`. Sin el texto ni su huella. Reservados: ninguno.

### `sucesos.hecho-relevante-descartado` · versión 1

Lo publica el descarte con fundamento del hecho relevante (T1-27, REQ-SUC-006; contrato 24.3.1): su reloj de 24 h deja de correr. Datos: los campos comunes más `descartadoEn` y `motivos` (string[]: los motivos que se descartaron). El fundamento queda en el suceso, en el reloj y en la auditoría, no en el evento. Reservados: ninguno.

### `sucesos.alerta-de-reloj` · versión 1

Lo publica la tarea `sucesos.relojes-del-suceso` (`crearTareaDeRelojesDelSuceso` de `src/worker.ts`), una sola vez por reloj y estado: un reloj de 24 h abierto (restitución, restablecimiento o hecho relevante; técnico 8.3.1 y contrato 7.6.4.1 y 24.3.1) por vencer desde la hora 18 o vencido. La tarea lee en SQL solo los relojes que todavía no tienen la alerta del estado que les toca (un vencido ya alertado no se vuelve a leer), en lotes de 500 con cursor por (vence, id) (índice de `db/migraciones/0024-relojes-de-24-horas-sin-vencidos-alertados.sql`, que deja afuera a los vencidos ya alertados, T1-324), y escribe cada lote en sublotes de 20, cada uno en una transacción corta con un solo insert; la auditoría y el evento salen solo de las alertas que el insert dejó, en la misma transacción, así dos corridas a la vez no duplican y la cabeza de la auditoría no queda tomada durante todo el lote (T1-171). Datos: los campos comunes más `relojId`, `tipo` (`restitucion` \| `restablecimiento` \| `hecho_relevante`), `estado` (`por_vencer` \| `vencido`) y `vence`. Reservados: ninguno.

### `sucesos.contacto-de-emergencia-registrado` · versión 1

Lo publica el alta de un contacto de emergencia del ramal (T1-27, REQ-SUC-023). Datos: `contactoId`, `empresaId`, `linea`, `ramal`, `tipo` (`policia`, `bomberos`, `emergencias_medicas`, `defensa_civil`, `centro_de_control` o `guardia_legal`), `provincia`, `departamento`, `municipio` (string \| null), `activo` y `version`. Sin el nombre ni el teléfono. Reservados: ninguno.

### `sucesos.contacto-de-emergencia-actualizado` · versión 1

Lo publica cada edición de un contacto. Datos: los de `sucesos.contacto-de-emergencia-registrado` más `cambios` (string[]). Reservados: ninguno.

### `sucesos.recurso-de-auxilio-registrado` · versión 1

Lo publica el alta de un recurso de auxilio del ramal (T1-27, REQ-SUC-023; técnico 8.1.7 inc. 5). Datos: `recursoId`, `empresaId`, `linea`, `ramal`, `tipo` (`grua`, `equipo_de_rescate`, `brigada`, `comunicaciones`, `senalamiento`, `vehiculo` u `otro`), `base`, `baseKm`, `estado` (`disponible` \| `en_uso` \| `fuera_de_servicio`) y `version`. Reservados: ninguno.

### `sucesos.recurso-de-auxilio-actualizado` · versión 1

Lo publica cada edición de un recurso (por ejemplo, cuando pasa a fuera de servicio). Datos: los de `sucesos.recurso-de-auxilio-registrado` más `cambios` (string[]). Reservados: ninguno.

### `sucesos.informe-de-investigacion-firmado` · versión 1

Lo publica la firma del informe de investigación (T1-30, REQ-SUC-009). Datos: los campos comunes más `informeId`, `firmadoEn`, `huella` (SHA-256 de lo firmado), `causas` (cuántas: los textos no salen, pueden nombrar personas) y `medidas` (ids del cronograma; vacío si se firmó con el fundamento de que no hacen falta). Reservados: ninguno.

### `sucesos.medida-registrada` · versión 1

Lo publica el alta de una medida preventiva o correctiva (T1-30, REQ-SUC-013). Datos: los campos comunes más `medidaId`, `origen` (`investigacion` \| `cnrt` \| `jst` \| `otra_autoridad`), `autoridad` (string \| null), `responsable` (solo si es un cargo del catálogo de `@crm/identidad`, por código o por su nombre exacto; si no, el campo no viene: nunca el nombre de una persona; T1-129), `vence` (`AAAA-MM-DD`) e `informeId` (string \| null). Sin la descripción. Reservados: ninguno.

### `sucesos.medida-actualizada` · versión 1

Lo publica el cumplimiento (con evidencia) y la verificación de eficacia de una medida. Datos: los campos comunes más `medidaId`, `estado` (`pendiente` \| `cumplida` \| `verificada`), `cumplidaEn` y `verificadaEn` (string \| null). Reservados: ninguno.

### `sucesos.alerta-de-medida` · versión 1

Lo publica la tarea `sucesos.medidas-vencidas` (`crearTareaDeMedidasVencidas` de `src/worker.ts`), una sola vez por medida vencida sin cumplir (REQ-SUC-013). Antes de avisar bloquea la medida (`for update`) y vuelve a comprobar que siga pendiente y vencida: una cumplida entre la lectura y el aviso no avisa (T1-129). Datos: los campos comunes más `medidaId`, `origen`, `responsable` (como en `sucesos.medida-registrada`: solo si es un cargo del catálogo), `vence` y `avisadaEn`. Reservados: ninguno.

### `sucesos.suceso-cerrado` · versión 1

Lo publica el cierre del suceso (T1-30, REQ-SUC-009; técnico 8.3), junto con `sucesos.suceso-actualizado` (`cambios: ["estado"]`). Datos: los campos comunes más `cerradoEn` e `informeId`. Reservados: ninguno.

### `sucesos.planilla-de-costos-firmada` · versión 1

Lo publica la firma de la planilla SO-PE-001/04 de un daño por terceros (T1-31, REQ-SUC-027; contrato 9.3.3), una sola vez por daño: los costos del suceso para el ERP y el reclamo al tercero o a la aseguradora. Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `danoId` | string | Id del daño |
| `firmadoEn` | string | Cuándo se firmó |
| `inicio`, `fin` | string | Inicio y fin de los trabajos (ISO 8601) |
| `huella` | string | SHA-256 de lo firmado (inicio, fin y renglones) |
| `moneda` | `ARS` | Moneda de los importes |
| `total` | string | Total de la planilla, en pesos con dos decimales |
| `porArea` | `{ area, total }[]` | Total de cada área con costos, en el orden de la planilla |
| `costos` | `{ costoId, area, rubro, cantidad, unidad, precioUnitario, total }[]` | Los renglones; `cantidad` es un número con hasta tres decimales, los importes son texto con dos |

Reservados: ninguno.

### `sucesos.convenio-de-pasajeros-vinculado` · versión 1

Lo publica el vínculo del suceso con un tren de pasajeros a su convenio (T1-32, REQ-SUC-028), una vez por suceso. Lo usará el informe a la CNRT con copia al operador (T1-73). Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `vinculoId` | string | Id del vínculo |
| `convenio` | string | Id del convenio del catálogo (`dominio/convenios.ts`) |
| `operador` | `SOFSE` | Operador de pasajeros del convenio |
| `tren` | string | Tren de pasajeros involucrado |
| `plazoDeAviso` | `48_horas_corridas` \| `2_dias_habiles` | Plazo del aviso de demandas del convenio |

### `sucesos.demanda-registrada` · versión 1

Lo publica el registro de una demanda o un reclamo vinculado al suceso (T1-32, REQ-SUC-029): abrió el reloj del aviso al operador. Datos: los campos comunes más `demandaId`, `convenio`, `tipo` (`demanda` o `reclamo`), `recibidaEn`, `plazo` y `vence` (ISO 8601). Sin la referencia.

### `sucesos.demanda-avisada` · versión 1

Lo publica el aviso fehaciente al operador con la copia de lo recibido adjunta y la constancia (T1-32, REQ-SUC-029), una vez por demanda. Datos: los campos comunes más `demandaId`, `convenio`, `enviadoEn`, `medio`, `copiaHuella` y `constanciaHuella` (SHA-256), `vence` y `enPlazo`.

### `sucesos.alerta-de-remision` · versión 1

Lo publican las tareas de la remisión a la CNRT (T1-36): el parte de un día venció sin enviarse (REQ-SUC-018, `documento: "parte_diario"`, `estado: "sin_enviar"`) o el registro de un semestre está por vencer o vencido sin remitir (REQ-SUC-014, `documento: "registro_semestral"`, `estado: "por_vencer"` o `"vencido"`). Una sola vez por empresa, línea, documento, período y estado. Datos: `empresaId`, `linea`, `documento`, `periodo` (el día `AAAA-MM-DD` o el número del semestre, como texto), `estado`, `vence` y `avisadaEn` (ISO 8601). Reservados: ninguno.

### `sucesos.comunicacion-enviada` · versión 1

Lo publica el envío de una comunicación con constancia a todos sus destinos (T1-73; REQ-SUC-006, REQ-SUC-026 y REQ-SUC-028), una vez por suceso y tipo: el hecho relevante al Concedente y a la CNRT (contrato 24.3.1), el arrollamiento al registro de la CNRT y a la ART (CCT LF art. 34) o el informe del suceso con tren de pasajeros a la CNRT con copia al operador (Acuerdo Marco SOFSE–BCyL 2014, arts. 7 y 8). Datos: los campos comunes más `tipo` (`hecho_relevante` \| `arrollamiento` \| `informe_pasajeros`), `comunicaciones` (`[{ comunicacionId, destino, papel }]`, con `papel` `destinatario` o `copia`), `canal` (`correo_electronico` \| `nota` \| `tramites_a_distancia`), `enviadaEn`, `huella` (SHA-256 del texto enviado), `vence`, `cumplidoEn` (T1-172: la hora a la que quedó cumplido el reloj, la del envío o, si se registró retroactivo, la del registro; null si quedó a validar), `enPlazo` (`cumplidoEn` contra `vence`; solo el hecho relevante, si no, null) y `aValidarEn` (retroactivo con la evidencia de cada destino, cuya hora declarada cae en plazo y la del registro no, con vencimiento inclusivo: la hora declarada, a validar por otro usuario, con `cumplidoEn` y `enPlazo` en null; null en los demás). Sin los destinatarios ni el texto. Reservados: ninguno.

### `sucesos.constancia-de-comunicacion-asociada` · versión 1

Lo publica la asociación posterior de una evidencia del suceso como constancia de un envío (T1-172; REQ-SUC-006; contrato 24.3.1), junto con su auditoría (`asociar-constancia` sobre `sucesos.comunicacion/<id>`). Datos: los campos comunes más `comunicacionId`, `tipo`, `destino`, `evidenciaId`, `cumplidoEn` y `enPlazo` (el cumplimiento vigente del reloj del hecho relevante; null si la comunicación no tiene reloj o si quedó a validar), `aValidarEn` (la hora declarada del envío si el reloj quedó a validar; si con esta constancia cada destino de un envío retroactivo quedó con la suya, el paso a validar queda auditado como `a-validar` sobre `sucesos.reloj/<id>`, con `antes` y `despues`) y `cumplimientoMovido` (desde la revisión de la PR #384, siempre false: la constancia ya no mueve sola el cumplimiento a la hora del envío). Sin los destinatarios ni el texto. Reservados: ninguno.

### `sucesos.estado-de-situacion-emitido` · versión 1

Lo publica la emisión de un estado de situación nuevo de una línea a una fecha de corte (T1-144; REQ-SUC-034, SO-001 IV.4.8), una vez por informe y junto con su auditoría: emitir otra vez el mismo corte con el mismo contenido (`nuevo: false`) no lo publica. Es de toda la línea, así que no lleva los campos comunes del recurso. Datos: `informeId`, `empresaId`, `linea`, `corte`, `plantilla`, `version`, `huella` (SHA-256 del PDF), `huellaDatos` (SHA-256 del JSON canónico de los datos) y `emitidoEn`. Reservados: ninguno.

## Emisión transaccional de informes

Contrato que sucesos fija para `emitir` de `@crm/informes` (T1-144; ADR 0012 §1 aplicado por analogía; lo cumple T1-143 en `plataforma/informes`). El tipo es `EmisionTransaccional` de `src/aplicacion/informes.ts`:

1. `emitir` recibe la entrada de hoy (`empresa`, `linea`, `plantilla`, `version`, `corte`, `datos`) más `alRegistrar?: (trx, informe) => Promise<void>`.
2. Genera y sube el PDF antes y fuera de la transacción (nunca llama al almacén con una transacción abierta).
3. Solo si el informe es nuevo, en una transacción sobre la misma base: inserta en `informes.emitidos` y llama a `alRegistrar` con esa misma `trx` y el informe registrado. Si `alRegistrar` falla, la transacción se deshace (no queda fila; el PDF subido queda huérfano, como hoy si falla el registro) y el error se propaga tal cual.
4. Una emisión repetida (misma empresa, plantilla, versión, corte y huella de los datos), incluida la que pierde la carrera con otra idéntica, devuelve `nuevo: false` y no llama a `alRegistrar`.
5. Cuando cumple 3 y 4, el resultado trae `registradoEnTransaccion: true` (también con `nuevo: false`).

`emitirConRegistro` (mismo archivo) corre `alRegistrar` una sola vez por informe: lo envuelve para que inserte antes la fila del informe en `sucesos.informes_registrados` (migración 0023) en la misma transacción y solo audite y publique si la insertó. Mientras `@crm/informes` no cumpla el contrato, si el resultado no trae `registradoEnTransaccion: true`, lo corre después en una transacción propia, también con `nuevo: false`: el registro del informe y su auditoría y publicación no son atómicos, pero si la segunda transacción falla, la reemisión del mismo corte audita y publica la emisión que había quedado sin hacerlo, una sola vez. Los informes emitidos antes de la migración 0023 no tienen fila: si se reemiten, su emisión se audita y publica otra vez (una sola). Cuando T1-143 cumpla el contrato, el camino atómico se activa sin cambiar sucesos; quitar el respaldo queda para una tarea posterior. Lo usa `emitirEstadoDeSituacion` (`src/aplicacion/tablero.ts`): en `alRegistrar` audita la emisión (`sucesos.estado-de-situacion/<id>`) y publica `sucesos.estado-de-situacion-emitido`, juntos. Los tests (`src/aplicacion/emisionTransaccional.test.ts`) prueban el contrato con un doble sobre la base real (incluidas la carrera entre dos emisiones idénticas y una falla de la transacción después de `alRegistrar`), el respaldo con el `@crm/informes` real (incluida la reemisión que completa una auditoría fallida) y que la emisión exige poder escribir la línea.

## Rutas del suceso

Bajo `/sucesos` (T1-22), con `config.permiso` `sucesos.suceso`: `GET /sucesos` (listado filtrado en SQL por el alcance, con `linea`, `ramal`, `estado`, `despuesDe` y `limite`), `POST /sucesos` (alta), `GET /sucesos/:id` (con sus relojes), `PATCH /sucesos/:id` (edición con `version`; 409 si cambió, si con bienes afectados cargados cambia la línea o la fecha civil del suceso (`suceso-con-bienes-afectados`), o si con el expediente abierto una reclasificación de `clase`, `categoria`, `subtipo` o `conTerceros` deja de exigir un documento que ya está cargado) y `POST /sucesos/:id/informar` (paso a «informado», 422 con los datos faltantes). El alta exige hora del suceso, hora de conocimiento, ramal y km (422 con todo lo que falta), toma la empresa del usuario y rechaza una línea o un ramal fuera de su alcance (404). La consulta, la edición y el informe cargan el suceso y llaman `exigir`: otra empresa u otro ramal reciben 404. En la edición la empresa no cambia nunca, y una línea o un ramal nuevos también pasan por `exigir`. El conductor y el jefe de tren entran por el cuerpo (`{ nombre, legajo }`) pero nunca salen en la respuesta.

## Rutas del expediente

Bajo `/sucesos` (T1-24, `src/http/expediente.ts`), con `config.permiso` `sucesos.expediente`: `GET /sucesos/expedientes` (listado filtrado en SQL por el alcance, con `estado` pendiente o presentado, `linea`, `ramal`, `despuesDe` y `limite`), `POST /sucesos/:id/expediente` (abre el expediente con `conOperador`, `conDanos` y `pasoANivel`), `GET /sucesos/:id/expediente` (la descarga: reloj, requisitos, faltantes y documentos con su versión vigente y sus firmas), `PATCH /sucesos/:id/expediente` (con `version`, hasta presentarlo; 409 si quita el operador o borra la empresa operadora ya registrada, o si un dato deja de exigir un documento que ya está cargado; 422 si registra una empresa operadora sin operador, también en `POST`), `POST /sucesos/:id/expediente/documentos` (documento nuevo con su versión 1), `POST /sucesos/:id/expediente/presentar` (con `version`; 422 con todos los faltantes, 409 si ya se presentó), `GET /sucesos/documentos/:id` (con todas sus versiones y firmas), `POST /sucesos/documentos/:id/versiones` (corrección con motivo), `POST /sucesos/documentos/:id/firmas` (`firmante` y la `version` que se leyó; 409 si ya no es la vigente o si esa persona ya firmó la versión con otro cargo, 422 si el formulario no pide ese cargo, 403 si quien firma no es de la empresa que ese cargo representa o no ocupa el cargo en la línea y el ramal del suceso; la firma devuelve `cargoOcupado`) y `GET /sucesos/firmas/:id`. Cada caso de uso carga el suceso del que cuelga (por su id, o el del documento o la firma) y llama `exigir`: otra empresa u otro ramal reciben 404. La excepción es el operador registrado en el expediente (`empresaOperadora`, en `POST` y `PATCH`): un usuario suyo con rol `operador` lee (`GET /sucesos/documentos/:id`) y firma los documentos que llevan su firma (acta conjunta e informe conjunto final), con su alcance de línea y ramal; el resto del suceso y del expediente le responde 404.

Los documentos reservados (informe /03 y denuncia; `DOCUMENTOS_RESERVADOS` de `src/dominio/expediente.ts`) se ven como existentes, con su tipo, número de versión y firmas, y cuentan para la completitud; su `contenido`, su `huella` y su `motivo` salen en null por todas las rutas, para todos los roles. La auditoría y los eventos de lo reservado guardan solo ids. Su lectura auditada es T1-87.

## Rutas de las evidencias y las personas

Bajo `/sucesos` (T1-29, `src/http/evidencias.ts`), con `config.permiso` `sucesos.evidencia`, `sucesos.expediente` y `sucesos.persona`: `GET /sucesos/evidencias` (listado filtrado en SQL por el alcance, con `linea`, `ramal`, `despuesDe` y `limite`), `GET /sucesos/:id/evidencias` (por hora de captura, paginado con `limite` y `despuesDe`; `siguiente` viene solo si hay otra página; T1-129), `POST /sucesos/:id/evidencias` (`archivo` con `tipo` y `contenido` en base64, `capturadaEn`, `origenDeCaptura`, `autor`, `nombreDeArchivo` y `descripcion`, estos dos sin datos personales; 422 con la captura a futuro o un autor que no es un identificador, 415 si el tipo no es JPEG, PNG o PDF o no coincide con el contenido, 413 si el archivo o el cuerpo superan `tamanoMaximoDeArchivo`, 429 pasado el límite de cargas del usuario en el suceso), `GET /sucesos/evidencias/:id`, `POST /sucesos/:id/expediente/verificacion` (la pueden pedir todos los que leen el suceso, también la CNRT; los documentos salen sin huella; 409 si hay otra del mismo suceso en curso, 422 si pasa el tope de archivos o de bytes), `POST /sucesos/:id/personas` (`rol` y los datos de la persona; 422 sin nombre, documento ni legajo) y `GET /sucesos/:id/personas/cantidad` (solo cuántos testigos, víctimas y personas con lesiones hay; la usa T1-37). Ninguna ruta reemplaza ni borra una evidencia. Ninguna ruta devuelve los datos de las personas ni el contenido de la denuncia, a ningún rol (tampoco al concesionario): la respuesta del alta, la auditoría y el evento llevan solo el id y el rol, nunca el valor ni un SHA-256 simple. Su lectura auditada con el rol de datos reservados es T1-87. Cada caso de uso carga el suceso (por su id, o el de la evidencia) y llama `exigir`: otra empresa u otro ramal reciben 404, el 404 de una evidencia no nombra su suceso, y no ven nada en los listados.

## Rutas de la investigación, las medidas y el cierre

Bajo `/sucesos` (T1-30, `src/http/investigacion.ts`), con `config.permiso` `sucesos.investigacion`, `sucesos.medida` y `sucesos.suceso` (el cierre): `GET /sucesos/investigaciones` (listado filtrado en SQL por el alcance, con `linea`, `ramal`, `firmado`, `despuesDe` y `limite`), `POST /sucesos/:id/investigacion` (`causas`, `conclusiones` y `fundamentoSinMedidas`; 409 si ya existe o el suceso está cerrado), `GET /sucesos/:id/investigacion` (con su cronograma), `GET /sucesos/investigaciones/:id`, `PATCH /sucesos/investigaciones/:id` (con `version`; 409 si cambió o ya está firmado), `POST /sucesos/investigaciones/:id/firma` (con `version`; 422 sin causa o sin medidas ni fundamento, o con medidas y fundamento; 403 si no firma un `concesionario` de la empresa del suceso), `GET /sucesos/medidas` (listado filtrado en SQL por el alcance, con `linea`, `ramal`, `estado`, `vencidas` (`true`: solo las vencidas sin cumplir; `false`: todas menos esas; T1-129), `despuesDe` y `limite`), `GET` y `POST /sucesos/:id/medidas` (`origen`, `autoridad`, `descripcion`, `responsable` y `vence`; 422 sin autoridad en «otra autoridad» o con un vencimiento anterior al suceso, 409 si es de la investigación y no hay informe o ya está firmado), `GET /sucesos/medidas/:id` (con `vencida`, `alertadaEn` y los ids de sus evidencias), `POST /sucesos/medidas/:id/evidencias` (como `POST /sucesos/:id/evidencias`), `POST /sucesos/medidas/:id/cumplimiento` (`cumplidaEn` y `version`; 422 sin evidencia) y `POST /sucesos/medidas/:id/verificacion` (`verificadaEn`, `evaluacionDeEficacia` y `version`; 409 si no está cumplida, 422 sin la evaluación) y `POST /sucesos/:id/cierre` (`version` del suceso; 409 si no está normalizado o ya está cerrado, 422 con todo lo que falta: el informe firmado, el expediente presentado y sus documentos del cierre). Cada caso de uso carga el suceso (por su id, o el del informe o la medida) y llama `exigir`: otra empresa u otro ramal reciben 404, el 404 de un informe o una medida no nombra el suceso, y no ven nada en los listados.

## Rutas de los daños de terceros y los arrollamientos

Bajo `/sucesos` (T1-31, `src/http/danos.ts`), con `config.permiso` `sucesos.dano-de-terceros` y `sucesos.arrollamiento`: `GET /sucesos/danos` (listado filtrado en SQL por el alcance, con `linea`, `ramal`, `reconstruccion`, `despuesDe` y `limite`), `POST /sucesos/:id/dano` (`descripcion`; 422 si el suceso no es con terceros, 409 si ya tiene su daño), `GET /sucesos/:id/dano` y `GET /sucesos/danos/:id` (con bienes, costos, totales por área, planilla y reconstrucción), `POST /sucesos/danos/:id/bienes` (`tipo`, `descripcion`, `ramal` y `km`; 409 con la reconstrucción cerrada), `POST /sucesos/danos/:id/costos` (`area`, `rubro`, `cantidad`, `unidad` y `precioUnitario` como texto; 409 con la planilla firmada), `POST /sucesos/danos/:id/planilla/firma` (`inicio`, `fin` y `version`; 422 sin costos o con las fechas fuera de rango, 409 si ya está firmada o cambió, 403 si no firma un `concesionario` de la empresa del suceso que ocupa `jefe_up` en su línea y ramal) y `POST /sucesos/danos/:id/reconstruccion` (`estado` en curso o cerrada, `en` y `version`; 409 si no avanza, 422 si se cierra sin bienes o sin la planilla firmada); `GET /sucesos/arrollamientos` (listado filtrado en SQL por el alcance, con `linea`, `ramal`, `despuesDe` y `limite`), `POST /sucesos/:id/arrollamiento` (sin cuerpo; 422 si no es una colisión con persona con el legajo del conductor, 409 si ya está), `GET /sucesos/:id/arrollamiento` y `GET /sucesos/arrollamientos/:id` (con el `historial`: los otros arrollamientos del mismo legajo en la empresa del suceso que el usuario puede ver, por hora del suceso). Ninguna respuesta, auditoría ni listado lleva el legajo ni el nombre del conductor. Cada caso de uso carga el suceso (por su id, o el del daño o el arrollamiento) y llama `exigir`: otra empresa u otro ramal reciben 404, el 404 de un daño o un arrollamiento no nombra el suceso, y no ven nada en los listados.

## Rutas de los convenios de pasajeros y las demandas

Bajo `/sucesos` (T1-32, `src/http/convenios.ts`), con `config.permiso` `sucesos.convenio-de-pasajeros` y `sucesos.demanda`: `GET /sucesos/convenios-de-pasajeros` (el catálogo, con plazo y calendario de cada convenio), `GET /sucesos/convenios-de-pasajeros/estadistica?desde=&hasta=&corte=&linea=&ramal=` (REQ-SUC-028: por convenio, en el orden del catálogo y con todos, los sucesos, accidentes, incidentes, por gravedad, víctimas y demandas avisadas y en plazo, más el total; período por la fecha del suceso en Argentina, solo lo registrado hasta el `corte`, por omisión ahora, y la `huella` SHA-256 de lo emitido: con el mismo período, corte y alcance sale lo mismo aunque después se edite el suceso: es reproducible al corte para un alcance fijo; 422 si el período o el corte no cierran. T1-141, migración `0018-convenios-y-estado-de-situacion-al-corte.sql`: lo que la estadística suma del suceso (empresa, línea, ramal, clase, gravedad, hora del suceso y víctimas) se guarda en `datos_del_vinculo`, inalterable, una foto al vincular y otra en cada edición del suceso vinculado que lo cambia, con la hora de la aplicación; la estadística usa la última foto registrada hasta el corte, y el período y los filtros `linea` y `ramal` van sobre esa foto, así que una edición anterior al corte cuenta y una posterior no; el alcance del usuario va sobre esa foto y, además, sobre el suceso hoy (T1-323): un usuario cuyo alcance ya no incluye el suceso (porque cambió el suceso o su alcance) deja de verlo, aunque el corte sea anterior, y su respuesta es la misma que si el suceso no existiera; los vínculos anteriores a la migración tienen una foto con los datos del suceso al migrar y la hora del vínculo. Las demandas, avisadas y avisadas en plazo se cuentan en la consulta, por vínculo: en plazo es el aviso enviado hasta el `vence` de su reloj `demanda:<id>`, el que contó `relojDeDemanda` con el plazo y el calendario del convenio), `GET /sucesos/convenios-de-pasajeros/vinculos` (listado filtrado en SQL por el alcance, con `linea`, `ramal`, `convenio`, `despuesDe` y `limite`), `POST /sucesos/:id/convenio-de-pasajeros` (`convenio` y `tren`; 422 si el convenio no rige en la línea del suceso, 409 si ya tiene; después, editar el suceso a una línea donde su convenio no rige responde 422 `convenio-no-rige-en-la-linea` con el error en `linea`, y el suceso no cambia), `GET /sucesos/:id/convenio-de-pasajeros` (con sus demandas; 404 si no tiene); `GET /sucesos/demandas` (listado filtrado en SQL por el alcance, con `linea`, `ramal`, `convenio`, `pendientes`, `despuesDe` y `limite`), `POST /sucesos/:id/demandas` (`tipo`, `referencia` y `recibidaEn`; 422 si el suceso no tiene convenio o la recepción es anterior al suceso o futura), `GET /sucesos/:id/demandas`, `GET /sucesos/demandas/:id` (con `plazo`, `calendario`, `vence`, `estado` del reloj y el aviso con `enPlazo`) y `POST /sucesos/demandas/:id/aviso` (`enviadoEn`, `medio`, `destinatario`, `copia` y `constancia` con su SHA-256; 422 si falta algo o el envío es anterior a la recepción, 409 si ya tiene aviso). Cada caso de uso carga el suceso (por su id, o el de la demanda) y llama `exigir`: otra empresa u otro ramal reciben 404, el 404 de una demanda no nombra el suceso, y no ven nada en los listados ni en la estadística.

## Rutas del tablero de seguimiento y el estado de situación

Bajo `/sucesos` (T1-34, `src/http/tablero.ts`; REQ-SUC-034, SO-PE-001 V.7 y SO-001 IV.4.8), con `config.permiso` `sucesos.suceso` (el tablero) y `sucesos.estado-de-situacion`: `GET /sucesos/tablero` (los sucesos no cerrados, filtrados en SQL por el alcance con `filtroDeAlcance`, con `linea`, `ramal`, `despuesDe` y `limite`; cada uno con sus relojes de `relojes_del_suceso` evaluados ahora en `en_curso`, `por_vencer`, `vencido`, `cumplido`, `cumplido_tarde` o `a_validar` (T1-172: envío retroactivo del hecho relevante con constancia, ni cumplido ni vencido, con `aValidarEn`, `cumplidoEn` null y sin exposición; el estado de situación lo cuenta aparte en `resumen.relojes.a_validar`, que solo aparece si hay alguno, y el PDF lo dice aparte en el resumen), sin los descartados, y `proximoVencimiento`, el del reloj pendiente que vence antes; ordenados por ese vencimiento, los que no tienen pendientes al final, y paginados con un cursor opaco sobre ese orden), `GET /sucesos/estado-de-situacion?linea=&corte=&empresa=` (los datos a la fecha de corte sin emitirlos), `POST /sucesos/estado-de-situacion` (`linea` y `corte`: emite el PDF con la plantilla `estado-de-situacion-de-sucesos` v1 de `src/dominio/plantillaDeEstadoDeSituacion.ts` sobre `@crm/informes`, lo guarda en el almacén con bloqueo de objetos, audita la emisión como `sucesos.estado-de-situacion/<id>` y publica `sucesos.estado-de-situacion-emitido`, juntos (ver «Emisión transaccional de informes»); 201 la primera vez y 200 con `nuevo: false` si ya estaba emitido con el mismo corte y contenido), `GET /sucesos/estado-de-situacion/:id` y `GET /sucesos/estado-de-situacion/:id/pdf`. El estado de situación es de toda una línea de una empresa (por omisión, la del usuario; la emisión, siempre la suya): quien no ve la línea entera (otra empresa, o un subcontratista de un ramal) recibe 404. Sus datos (`estadoDeSituacion` de `src/dominio/tablero.ts`) toman los sucesos ocurridos y cargados hasta el corte (`registrado_en`) y no cerrados hasta el corte, y cada reloj cargado hasta el corte que corría al corte con su estado al corte: un cumplimiento o un descarte cuenta solo si su hora del hecho y su hora de carga (`cumplimiento_registrado_en`, `descarte_registrado_en`, que pone la base al cargarlo; T1-141, migración 0018) son hasta el corte, y el corte no puede ser posterior a ahora (422). Así el mismo corte da el mismo contenido aunque después se cargue un hito o un suceso de una hora anterior; una corrección de un dato del suceso (ramal, km, clasificación) o de las horas de un reloj abierto cargada después sí lo cambia, y sale como otro informe. Las horas de carga son las de la base y el corte se compara con ellas. Sin almacén configurado, la emisión y la lectura de un emitido responden 503.

## Rutas de los indicadores, la recurrencia y la exposición de referencia

Bajo `/sucesos` (T1-35, `src/http/indicadores.ts` y `src/http/tablero.ts`; REQ-SUC-035 y REQ-SUC-036; SO-PE-001 V.1.12, V.2.1, V.2.6 y V.3.3.7; anexo IV 3), todas con `config.permiso` de lectura de `sucesos.suceso`; son lecturas: no auditan ni publican eventos. `GET /sucesos/indicadores?desde=&hasta=&linea=&ramal=` cuenta los sucesos ocurridos en el período (por la fecha en Argentina; 422 `periodo-invalido` si está al revés o pasa de 120 meses) que el usuario puede ver, filtrados en SQL con `filtroDeAlcance`, por clase, categoría (todas las del catálogo), tipología (las que tienen sucesos), gravedad (todas), línea, ramal y mes (todos los del período), con `indicadoresDeSucesos` de `src/dominio/indicadores.ts`. `GET /sucesos/:id/recurrencia` dice si el suceso es recurrente y lista sus antecedentes (`src/dominio/recurrencia.ts`): los sucesos del mismo ramal en los 12 meses anteriores (sin el propio ni los posteriores) que el usuario puede ver, en el mismo km (`km`: a 100 m o menos de la progresiva del suceso en el mismo ramal, por distancia real, `toleranciaKm` en la respuesta; T1-142) o, si el suceso fue en un paso a nivel de la red (subtipo en paso a nivel o formulario /03 «regular»; un cruce irregular no cuenta), en el mismo paso (`paso_a_nivel`): el paso de la red más cercano, a 100 m o menos, que da `ConsultasDeRed.pasosANivelCercanos` a la fecha del suceso; un antecedente es del paso si él también fue en un paso a nivel (con la misma regla) y ese paso es también el más cercano a él (SO-PE-001 V.3.3.7). La consulta filtra en SQL por esa distancia (o por la cercanía al paso) y por el alcance antes del tope de 500 antecedentes, así lo que no cuenta no desplaza a lo que sí; si hay más, van los 500 más recientes y `truncado: true`. Un suceso que el usuario no ve responde 404. Lectura propia a validar con Seguridad Operacional (pendiente en `plan/decisiones.md`): el «mismo km» como 100 m o menos por distancia real y la tolerancia de 100 m del paso. `GET /sucesos/tablero` suma a cada reloj `exposicion` (la multa de referencia en UP y en US$ de un reloj vencido o cumplido tarde con multa propia, rotulada «Exposición de referencia» y `exigible: false`; null en los demás), con el escenario de peaje de `?escenario=` (422 si no existe) o, sin él, el tope del peaje de la línea de cada suceso; la página devuelve el `escenario` elegido y la `advertencia` «Interpretación: validar con el asesor». Cambiar el escenario cambia los US$ y nunca las UP. `GET /sucesos/escenarios-de-peaje` publica el piso y el tope de cada línea (PBCP 7.1 y 7.2) y la regla UP = 100 × peaje máximo.

## Rutas del parte diario y el registro semestral

Bajo `/sucesos` (T1-36, `src/http/parteYRegistro.ts`; REQ-SUC-018 y REQ-SUC-014), con `config.permiso` de lectura de `sucesos.parte-diario` y `sucesos.registro-semestral`; son lecturas: no auditan ni publican eventos. `GET /sucesos/parte-diario?dia=&linea=&despuesDe=` (el contenido del parte del día, por páginas de 1.000 sucesos en el orden del parte: cada página trae las novedades, ampliaciones y cortes de vía de sus sucesos, y `siguiente`, el cursor de la página siguiente con el corte de la primera, así el parte de hoy pedido por páginas es uno solo aunque después se cargue otro suceso; un cursor de otro día o mal formado, 400 `cursor-invalido`; un día futuro o inválido, 422; T1-142), `GET /sucesos/registro-semestral?semestre=&corte=&linea=` (el contenido del registro del semestre a la fecha de corte, con la huella y la fecha de remisión; un corte futuro o anterior al semestre, 422; sin zona horaria, 400) y `GET /sucesos/:id/registro-semestral?corte=` (la fila de un suceso y su semestre; carga el suceso y llama `exigir`: fuera del alcance, 404; del SGSO, 422; cargado después del corte, 422 `fuera-del-registro-al-corte`, como en el contenido del registro). El parte y el registro filtran en SQL por la empresa, la línea y el ramal del alcance (`filtroDeAlcance`): nadie ve sucesos ajenos en el contenido. Más de 5.000 sucesos en el registro responden 422: se pide por línea. El parte nunca se rechaza por cantidad: va por páginas. La emisión con plantilla y el envío con constancia son de T1-72.

## Rutas del plan de respuesta

Bajo `/sucesos/plan-de-respuesta` (T1-33), cada una con `config.permiso` (`sucesos.plan-de-respuesta`, `sucesos.simulacro`, `sucesos.personal-del-pre` y `sucesos.capacitacion`): `GET situacion?linea=` (qué PRE rige, relojes y revisiones pendientes), `versiones` (listado, alta, lectura, `POST :id/comunicacion` y `POST :id/coordinaciones`), `cambios-significativos`, `simulacros` (listado, alta, lectura y edición), `personal` (padrón: listado, alta y edición) y `capacitaciones` (listado, alta, lectura, edición, `GET faltantes?anio=` y `GET exportacion?anio=&formato=csv`). El alta toma la empresa del usuario; leer o escribir un registro de otra empresa, línea o ramal responde 404; la exportación del registro anual lleva datos personales y queda en la auditoría.

## Rutas de los pedidos de informe y del paso a nivel

Bajo `/sucesos` (T1-25, `src/http/pedidosYPaso.ts`), con `config.permiso` `sucesos.pedido-de-informe` y `sucesos.paso-a-nivel`: `GET /sucesos/pedidos-de-informe` (listado filtrado en SQL por el alcance, con `linea`, `ramal`, `pendientes`, `despuesDe` y `limite`), `GET /sucesos/:id/pedidos-de-informe` (el reloj de cada agente), `GET /sucesos/:id/pedidos-de-informe/cantidad` (solo cuántos pedidos y descargos hay; la usa T1-37), `POST /sucesos/:id/pedidos-de-informe` (`agente`, `contenido` y `notificadoEn`; 422 sin agente o con una notificación anterior al suceso o a futuro), `GET /sucesos/pedidos-de-informe/:id`, `POST /sucesos/pedidos-de-informe/:id/descargo` (`contenido`, `firmadoEn` y `recibidoEn`; 409 si ya tiene descargo, 422 si se firmó antes de la notificación o se recibió antes de firmarse), `GET /sucesos/descargos/:id`, `GET /sucesos/:id/paso-a-nivel` (órdenes emitidas y cierre del cruce) y `POST /sucesos/:id/paso-a-nivel/cierre` (`cerradoEn` y `cruceId`; 409 sin expediente o si ya se cerró, 422 si no es un accidente en un cruce irregular, si la fecha cae fuera de rango o si falta la constancia de escribano completa). Si trae `cruceId` (T1-118), antes de registrar el cierre lo valida con `ConsultasDeRed.pasoANivel` a la fecha del cierre en Argentina, dentro de la transacción (`validarCruceDelCierre` de `src/dominio/pasoANivel.ts`): tiene que ser un PaN vigente ese día, en la línea, el ramal y el mismo km del suceso (al metro, el criterio del suscriptor de red ferroviaria; interpretación a validar con el asesor). Si no, 422 sobre el campo `cruceId` con `cruce-inexistente`, `cruce-de-otro-ramal` (otra línea u otro ramal, esté vigente o no), `cruce-dado-de-baja` o `cruce-en-otro-km` (estos dos, solo para un PaN de la línea y el ramal del suceso), con mensajes fijos que no muestran la línea, el ramal ni el km del PaN encontrado (la ruta no sirve para enumerar el maestro de PaN de otras líneas), y no se registra ni publica nada; sin la consulta en el puerto, 503 `red-no-disponible`. Las respuestas de los pedidos y descargos tienen solo ids, horas y el estado del reloj: nunca el agente, el contenido ni la huella, para ningún rol. Cada caso de uso carga el suceso del que cuelga (por su id, o el del pedido o el descargo) y llama `exigir`: otra empresa u otro ramal reciben 404, y el 404 de un pedido o un descargo no nombra el suceso.

## Rutas de los avisos, la difusión y el hecho relevante

Bajo `/sucesos` (T1-27, `src/http/avisos.ts`), con `config.permiso` `sucesos.aviso`, `sucesos.difusion` y `sucesos.hecho-relevante`: `GET /sucesos/avisos` (listado de los enviados, filtrado en SQL por el alcance, con `linea`, `ramal`, `despuesDe` y `limite`), `GET /sucesos/:id/avisos` (la derivación con los contactos de la jurisdicción para cada aviso a emergencias y a la guardia legal, y los enviados; `personalHerido` y `perdidaCarga` en la consulta), `POST /sucesos/:id/avisos` (`tipo`, `destino`, `destinatario`, `canal`, `enviadoEn`, `texto`, `validacionId` y `circunstancias`; 422 si el suceso no lo deriva, si es el del hecho relevante, que comunica T1-73, si falta la validación del mismo texto y destino o si el texto lleva datos reservados), `GET /sucesos/avisos/:id`, `POST /sucesos/:id/validaciones-de-difusion` (`destino` y `texto`; 403 si no la da un `concesionario` de la empresa del suceso, 422 si el destino no la necesita o el texto lleva datos reservados) y `POST /sucesos/:id/hecho-relevante/descarte` (`fundamento` de al menos 20 caracteres y la `version` del suceso; 409 si cambió la versión, ya se descartó, no hay motivos o el reloj ya se cumplió). Cada caso de uso carga el suceso (por su id, o el del aviso) y llama `exigir`: otra empresa u otro ramal reciben 404 y no ven nada en los listados.

## Rutas de las comunicaciones con constancia

Bajo `/sucesos` (T1-73, `src/http/comunicaciones.ts`), con `config.permiso` `sucesos.comunicacion`: `GET /sucesos/comunicaciones` (listado de las enviadas, filtrado en SQL por el alcance, con `linea`, `ramal`, `tipo`, `despuesDe` y `limite`; sin el texto), `GET /sucesos/:id/comunicaciones` (las que corresponden al suceso con sus destinos, el `asunto`, el `texto` que sale, su `huella` SHA-256, si ya se `enviada` y el `vence` del reloj del hecho relevante; más las enviadas), `POST /sucesos/:id/comunicaciones` (`tipo`, la `huella` leída, `canal` escrito, `enviadaEn` y `envios`, uno por destino con `destinatario`, la `constancia` de recepción como nota libre y la `evidenciaId` que lo prueba, si se tienen; 409 si ya salió o la huella no es la del texto actual, 422 si no corresponde al suceso, falta un destino, la hora no tiene zona, es anterior al suceso o posterior a la hora del servidor más 15 minutos, la evidencia no es una cargada en el suceso o el texto lleva datos reservados; la respuesta suma `retroactiva`, `cumplidoEn`, `aValidarEn` y, en cada envío, sus `constancias`), `POST /sucesos/comunicaciones/:id/constancias` (`evidenciaId`: asocia después una evidencia del suceso como constancia del envío; 409 si ya estaba, 422 si no es del suceso, se cargó después de la asociación o más de 15 minutos antes del envío; devuelve la `comunicacion` y el `reloj` del hecho relevante con `cumplidoEn`, `enPlazo`, `aValidarEn` y `movido`) y `GET /sucesos/comunicaciones/:id` (con el texto). Corresponden: el hecho relevante con motivos y sin descartar; el arrollamiento registrado (T1-31); el informe a pasajeros con el suceso vinculado a su convenio (T1-32). El texto lo redacta `redactarComunicacion` de `src/dominio/comunicaciones.ts` solo con datos no personales del suceso (número, ramal y km, horas, tipología, gravedad, víctimas como cantidades, interrupción, tren, motivos y convenio); igual se compara con los datos reservados del suceso antes de guardarlo. El envío del hecho relevante cumple su reloj de 24 h a la hora del envío, y después ya no se descarta. T1-172 (contrato 24.3.1: lo que prueba el envío es la constancia, no lo que declara quien registra): registrar el envío y asociar una constancia exigen, además del alcance, un usuario `concesionario` de la empresa del suceso que no combine ese rol con otro (403 para un operador, un subcontratista o un concesionario de otra empresa, sin escribir ni auditar nada). `enviadaEn` se acepta solo con zona horaria (`Z` u offset). Un envío registrado más de 15 minutos después de su `enviadaEn` (`MARGEN_DE_REGISTRO_MS` de `src/dominio/comunicaciones.ts`; sin artículo del pliego, en `plan/decisiones.md` para validar con el asesor) es retroactivo y, por regla general, cumple el reloj a la hora del registro: en plazo si el registro cae hasta el vencimiento inclusive, y cumplido tarde si no. La única excepción (`validarCambiaElPlazo` de `src/dominio/comunicaciones.ts`; revisión de la PR #384, decisión del 2026-12-18 «Envío retroactivo registrado dentro del plazo») es el retroactivo con la evidencia de cada destino cuya hora declarada cae en plazo y la del registro no: queda «a validar», ni cumplido ni vencido, con la hora declarada en `aValidarEn` hasta que otro usuario lo valide (T1-358). Las tres ramas: registro en plazo, cumple en plazo a la hora del registro sin «a validar»; declarada en plazo y registro fuera, con evidencia, «a validar» (sin evidencia, cumplido tarde a la hora del registro); las dos fuera de plazo, cumplido tarde a la hora del registro. Un envío dentro del margen cumple a su `enviadaEn`. El texto libre de `constancia` se guarda como nota y no habilita nada. La evidencia asociada después, cuando completa la de todos los destinos de un envío retroactivo, no mueve el cumplimiento: si la hora declarada cae en plazo y la del registro no, deja el reloj a validar, con su fila en `cumplimientos_de_reloj` y su auditoría; el tablero y el estado de situación lo muestran aparte. Una evidencia vale como constancia si se cargó hasta la hora del registro o de la asociación y no más de 15 minutos antes de `enviadaEn` (margen de carga y de reloj), sea o no retroactivo el envío. Los datos reservados se buscan en el texto como palabras completas (`contieneDatosReservadosEnLaComunicacion`): un legajo numérico que coincide con el número del suceso, el km o un número de la norma citada no lo bloquea. Cada caso de uso carga el suceso (por su id, o el de la comunicación) y llama `exigir`: otra empresa u otro ramal reciben 404, el 404 de una comunicación no nombra el suceso, y no ven nada en el listado.

## Rutas de los contactos y recursos de emergencia

Bajo `/sucesos` (T1-27, `src/http/avisos.ts`), con `config.permiso` `sucesos.contacto-de-emergencia` y `sucesos.recurso-de-auxilio`: `GET /sucesos/emergencias?linea=&ramal=&km=&fecha=` (REQ-SUC-023: los contactos de emergencias de la jurisdicción del km, del más específico al más general, los del centro de control y la guardia legal, y los recursos del ramal del más cercano al más lejano por su base; los que están en uso o fuera de servicio van en `noDisponibles`, nunca en `disponibles`), `GET` y `POST /sucesos/contactos-de-emergencia`, `PATCH /sucesos/contactos-de-emergencia/:id` (nombre, teléfono, canal alternativo y `activo`, con `version`), `GET` y `POST /sucesos/recursos-de-auxilio` y `PATCH /sucesos/recursos-de-auxilio/:id` (descripción, base, km de la base y estado, con `version`). El alta toma la empresa del usuario y exige la línea y el ramal; la consulta y los listados filtran en SQL por la empresa, la línea y el ramal del alcance; un ramal fuera del alcance responde 404.
