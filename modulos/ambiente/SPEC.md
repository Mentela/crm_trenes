# Módulo de gestión ambiental

Paquete `@crm/ambiente`, esquema `ambiente`. Registra la línea de base ambiental previa a la TdP (puntos relevados y pasivos preexistentes, con sus fotos), las versiones del SGAS, las licencias y permisos y los legajos ambientales de terceros con sus vencimientos, y después las inspecciones, los incidentes, los reportes y las auditorías ambientales, todo conservado durante la concesión y 10 años más. Requisitos: [plan/requisitos/AMB.md](../../plan/requisitos/AMB.md). Fuentes: contrato 19.4 y 24.3.3; circular 5, consulta 68; anexo IV 5.5.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests, cada una con su artículo: catálogo de pasivos (`catalogos.ts`), lectura del EXIF (`exif.ts`), captura de cada foto (`captura.ts`), reglas de la línea de base (`lineaDeBase.ts`), versiones, acto de la AC y reloj de la TdP (`versiones.ts`), presentación a la AC con constancia (`presentaciones.ts`), CSV de la exportación (`exportacion.ts`), vigencia del SGAS, las licencias y los legajos (`documentos.ts`), clasificación de los pasivos detectados, sus coincidencias con la línea de base y el reloj de 20 días hábiles (`pasivosDetectados.ts`), plan, cierre con evidencia, vencimiento y listado de abiertos de la remediación (`remediacion.ts`), inspecciones y desvío del «no conforme» (`inspecciones.ts`), ciclo de la acción correctiva y estado del desvío (`accionesCorrectivas.ts`), lectura del evento de sucesos, evaluación, contención, aviso del derrame y cierre del incidente ambiental (`incidentes.ts`), retiro de residuos y su cierre con certificado (`residuos.ts`), reuniones, convenios, permisos de paso y reclamos de la comunidad (`gestionSocial.ts`), pedidos de información de la AC, su plazo y los documentos de la respuesta (`pedidos.ts`), envíos a la AC con hora y constancia, su huella, su cumplimiento y la eximición en riesgo (`comunicaciones.ts`), textos que la auditoría no copia (`textosEnLaAuditoria.ts`), compromiso con sal de las huellas (`compromisoDeHuellas.ts`) y fecha de conservación (`conservacion.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica el evento (`puntos.ts`, `pasivos.ts`, `versiones.ts`, `reloj.ts`, `sgas.ts`, con lo común de la presentación a la AC en `presentaciones.ts`, `licencias.ts`, `legajos.ts`, `vencimientos.ts`, `pasivosDetectados.ts`, `remediaciones.ts`, `inspecciones.ts`, `desvios.ts`, `accionesCorrectivas.ts`, `incidentes.ts`, `residuos.ts`, `gestionSocial.ts`, `pedidos.ts`, con la subida de evidencias en `evidencias.ts` y la auditoría sin textos reservados en `textosDeLaAuditoria.ts` y las huellas que compromete en `huellasDeLaAuditoria.ts`), y la exportación auditada de los antecedentes (`exportacion.ts`) |
| `src/http/` | `crearPluginDeAmbiente(dependencias)`: el plugin de Fastify que monta `apps/api`, con sus esquemas (`esquemas.ts`); las rutas de los documentos con vencimiento, en `documentos.ts` con `esquemasDeDocumentos.ts`; las de los pasivos detectados, en `pasivosDetectados.ts` con `esquemasDePasivosDetectados.ts`; las de la remediación, en `remediaciones.ts` con `esquemasDeRemediaciones.ts`; las de las inspecciones, los desvíos y las acciones correctivas, en `inspecciones.ts` con `esquemasDeInspecciones.ts`; las de los incidentes ambientales, en `incidentes.ts` con `esquemasDeIncidentes.ts`; las de los retiros de residuos y la gestión social, en `residuos.ts` con `esquemasDeResiduos.ts`; las de los pedidos de información de la AC y la exportación, en `pedidos.ts` con `esquemasDePedidos.ts`; las de la presentación a la AC de la línea de base y del SGAS, en `presentaciones.ts` con `esquemasDePresentaciones.ts` |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/web/` | Pantallas: `paginas` (descriptores de `@crm/ui`) que monta `apps/web` bajo `/modulos/ambiente`. La app de campo de la línea de base (T1-55): `/campo` (portada: capturar, pendientes y rechazos de la cola, lo relevado en la vista), `/campo/punto` y `/campo/pasivo` (captura con fotos, sin conexión con la cola de `@crm/ui`), las tres de escritura. Lógica pura en `modelo.ts`; la cola del módulo en `cola.ts` |
| `src/worker.ts` | `suscriptores`, `crearSuscriptoresDeAmbiente({ concesion })` (el suscriptor `ambiente.incidentes-desde-sucesos`), `tareas` y `crearTareasDeAmbiente({ concesion, avisoDiasAntes, empresasConSgas })` (los relojes de la TdP, los avisos de vencimiento y de los reclamos sin respuesta, y las alertas de las remediaciones y las acciones correctivas vencidas), que registra `apps/worker` |
| `src/contratos.ts` | Lo único que puede importar otro módulo: eventos y tipos públicos |

## Montaje

`crearPluginDeAmbiente({ db, almacen, concesion })` recibe de la app:

- `db`: el Kysely de la base única.
- `almacen`: el almacén de `@crm/archivos` (S3 con bloqueo de objetos) donde quedan las fotos.
- `concesion`: `{ tomaDePosesion, finDeConcesion }`. La TdP es un instante (`Date`); el fin de la concesión, una fecha `AAAA-MM-DD`. Salen de la configuración de la app.
- `reloj` (opcional): la hora actual (`relojDelSistema` de `@crm/nucleo` si no se pasa).
- `toleranciaDeCoincidenciaKm` (opcional): la tolerancia en km con que se proponen las coincidencias de un pasivo detectado con la línea de base aprobada, entre 0 y 10 (0,1 km si no se pasa; «Interpretación: validar con el asesor»). `apps/api` todavía no la lee de su configuración: usa la de omisión.
- `plazoDeRespuestaDeReclamosDias` (opcional): el plazo en días corridos para responder un reclamo de la comunidad, de 1 a 365 (15 si no se pasa; «Interpretación: validar con el asesor»). Cada reclamo guarda el que regía al recibirlo. `apps/api` todavía no lo lee de su configuración: usa el de omisión.

El worker registra `crearTareasDeAmbiente({ concesion, avisoDiasAntes, empresasConSgas })` con la misma configuración: devuelve las tareas `ambiente.reloj-de-la-linea-de-base` (cron `7 * * * *`), `ambiente.reloj-del-sgas` (`17 * * * *`) `ambiente.vencimiento-de-documentos` (`27 * * * *`) `ambiente.remediacion-vencida` (`37 * * * *`) y `ambiente.accion-correctiva-vencida` (`47 * * * *`), todas en hora argentina. La de vencimientos también deja la alerta de los reclamos de la comunidad sin respuesta (REQ-AMB-012). `avisoDiasAntes` es la anticipación del aviso de los relojes hasta la TdP (30 días si no se configura); `empresasConSgas`, las empresas obligadas a presentar el SGAS (el concesionario) aunque todavía no hayan cargado ninguna versión.

## Línea de base (REQ-AMB-001, REQ-AMB-002)

- **Punto**: línea, ramal y km (la fuente de verdad), descripción, fecha del relevamiento (anterior a la TdP) y al menos una foto. Las coordenadas en WGS84 y en la faja de POSGAR 07 que corresponde se derivan de `plataforma/red` a la fecha del relevamiento; un ramal sin eje a esa fecha, de otra línea o un km fuera del eje no entra (422).
- **Pasivo**: tipo de un catálogo cerrado (`basural`, `rezago_de_infraestructura`, `derrame`, `otro`; `otro` con descripción obligatoria), línea, ramal, km de inicio y fin, extensión estimada en metros, fecha del relevamiento y al menos una foto.
- **Fotos**: JPEG o PNG, hasta 20 por alta, en base64 en el cuerpo JSON. Cada una se anota antes de subirla («Envíos con archivos», más abajo) y se sube antes de abrir la transacción que guarda, con huella SHA-256 y bloqueo en modo compliance; el registro guarda clave, versión, huella, tamaño y la captura. La fecha, hora y posición de captura salen del EXIF del archivo (DateTimeOriginal, OffsetTimeOriginal o, si falta, hora argentina, y GPS) y lo que el archivo no trae, de `dispositivo` (lo que manda la PWA); nunca de la hora de carga. Sin fecha o sin posición, la foto no entra. Una foto tomada en la TdP o después se rechaza para la línea de base. Las fotos no se editan.
- Las faltas salen todas juntas en un 422 `linea-de-base-invalida` con `errores[]` por campo.
- **Números** (T1-683): ninguno se redondea ni llega a la base sin entrar en su columna; si no entra, 422 en su campo, que dice cuántos decimales admite y cuál es el máximo. La regla está una sola vez, en `src/dominio/numeros.ts`, para la pantalla y la API, y `src/db/numeros.test.ts` la compara con la definición de cada columna `numeric`. Vale para todo el módulo.

  | Número | Columna | Admite |
  | --- | --- | --- |
  | Km (puntos, pasivos, inspecciones, residuos, gestión social) | `numeric(9, 3)`, desde 0 | hasta tres decimales y 999.999,999 (y dentro del eje del ramal) |
  | Extensión estimada, en metros | `numeric(12, 2)`, mayor que 0 | hasta dos decimales, de 0,01 a 9.999.999.999,99 |
  | Cantidad de un retiro de residuos | `numeric(14, 3)`, mayor que 0 | hasta tres decimales, de 0,001 a 99.999.999.999,999 |

  Los decimales se cuentan en el texto del número, no con multiplicaciones (`4.35 * 100` no da 435). En la pantalla se cuentan en lo que se escribió: «1.500» lleva tres y no pasa por 1,5. En la API, en el número que dio el JSON. El km de un incidente viene del evento del suceso y no pasa por esta regla: su columna de origen es igual.
- **Un alta rechazada en el teléfono** (T1-683): la lista de pendientes muestra el motivo y ofrece «Corregir», que abre la captura con lo cargado y sus mismas fotos (con la hora y la posición de cuando se sacaron). El corregido es un envío nuevo, con otra clave; al guardarse, en el servidor o en la cola, el rechazado sale de la lista. Si hay una captura sin guardar, antes de abrirlo pregunta. La línea o el ramal que ya no está en el alcance de la persona queda sin elegir, con el motivo, y no se guarda hasta que elija (contrato 7.2.10.2); avisa que el original puede haberse guardado ya.

## Versiones de la línea de base (REQ-AMB-003)

- **Versión**: la línea de base de una empresa en una línea (todos sus ramales) congelada. Guarda el contenido (puntos, pasivos y sus fotos con huella, clave y versión en el almacén) en JSON canónico y su huella SHA-256: cualquiera la verifica con el `contenido` que devuelve la ruta. Congelar sin cambios devuelve la última versión (200); con cambios crea la siguiente (`numero` correlativo, 201) y la anterior queda como estaba. La base rechaza cambiar lo congelado.
- **Estados**: `congelada` → `presentada` (con la presentación a la AC, más abajo) → `aprobada` u `observada`. Solo el **acto de la AC** (resultado, fecha, referencia y observaciones) pasa una versión a `aprobada` u `observada`, una vez por versión; la fecha no puede ser anterior al congelamiento, ni a la presentación si la hay, ni futura. Una versión observada se corrige con una versión nueva.
- **Reloj de la TdP**: por cada empresa y línea con línea de base en curso (algún punto, pasivo o versión), vence en la TdP configurada y avisa `avisoDiasAntes` días antes si no hay versión presentada. Se cumple con la primera presentación; una versión sobre la que la AC ya se expidió cuenta como presentada a más tardar al final del día del acto. Cada aviso (`por_vencer`, `vencido`) queda una sola vez en `avisos_reloj_linea_base`, auditado y publicado.
- Una versión no tiene ramal: un usuario restringido a algunos ramales no la congela ni la ve.

## SGAS (REQ-AMB-004)

- **Versión del SGAS**: de toda la empresa del usuario (sin línea ni ramal: un usuario acotado a algunas líneas o ramales no la registra ni la ve). Fecha desde la que rige (`vigenteDesde`), responsable, normas de referencia (al menos una, sin repetir: Ley 25.675, normas de desempeño de la IFC, del Banco Mundial y del BID) y documento de respaldo con huella. `numero` correlativo por empresa.
- Una versión nueva no borra ni corrige las anteriores (la base lo rechaza) y no puede regir antes que la última. La que regía en una fecha es la última vigente desde esa fecha o antes (a igual fecha, la de mayor número): `GET …/vigente?fecha=`.
- **Reloj del SGAS**: por cada empresa con alguna versión, o configurada en `empresasConSgas`, vence en la TdP y avisa `avisoDiasAntes` días antes si no hay versión presentada; se cumple con la primera presentación (`presentada_en`, que registra la presentación a la AC). Cada aviso (`por_vencer`, `vencido`) queda una sola vez en `avisos_reloj_sgas`, auditado y publicado.

## Presentación a la AC (REQ-AMB-003, REQ-AMB-004)

- **Presentación** (contrato 19.1.2, 19.4.1 a 19.4.3 y 19.6.1; anexo IV 5.5): `POST …/versiones/:id/presentacion` de la línea de base o del SGAS, con `version`. Registra `presentadaEn` (ISO 8601 con zona, no futura; en la línea de base, no anterior al congelamiento), `medio` (`mesa_de_entradas`, `expediente_electronico` o `correo_electronico`), `referencia` (la constancia de la entrega: número de nota, expediente o mesa de entradas) y, si se adjunta, el acuse de recibo (PDF o imagen), que va al almacén antes de abrir la transacción, con huella SHA-256 y bloqueo, bajo `ambiente/documentos/presentaciones/…`. Las faltas salen juntas en un 422 `presentacion-invalida`.
- **Constancia**: la presentación fija la `huella` de lo presentado: la del paquete congelado con puntos, pasivos y fotos (la de la versión de la línea de base) o la del documento del SGAS. La lectura de la versión la muestra en `presentacion`, con `aTiempo` (si se presentó antes de la TdP).
- **Una vez y la última**: cada versión se presenta una vez (409 `version-ya-presentada`), y solo la última de su empresa (y línea): con una posterior, 409 `version-reemplazada`. De la línea de base, solo una `congelada`: sobre una que la AC ya resolvió, 409 `version-ya-resuelta`. La versión de la línea de base pasa a `presentada`; las dos guardan `presentada_en`, que cumple su reloj de la TdP.
- La presentación no se modifica ni se borra (la base lo rechaza); se audita (`presentar`, con el antes y el después) y se publica.
- **Fechas válidas** (T1-95): `presentadaEn` tiene que existir en el calendario (ni 31 de noviembre, ni 29 de febrero de un año común, ni 24:00): si no, 422 `presentacion-invalida` y no se guarda nada.
- **Fuera de plazo** (anexo IV 5.5): una presentación posterior a la TdP queda con `aTiempo: false` y no oculta el incumplimiento: el reloj de la TdP (de la línea de base o del SGAS) avisa «vencido» igual, aunque corra después de la presentación.
- **La AC resuelve lo presentado** (decisión de dominio del 2026-11-28, contrato 19.4.1): el acto de la AC exige la presentación registrada de esa versión (409 `version-sin-presentar`) y no es anterior a ella. La base lo exige también (migración `0013`): una versión nace `congelada`, pasa a `presentada` solo con su presentación registrada (con la misma fecha) y a `aprobada` u `observada` solo con el acto de ese resultado; el estado no vuelve atrás.

## Licencias y permisos (REQ-AMB-005)

- **Licencia**: autoridad emisora, número, alcance (`obra`, `instalacion`, `linea` o `ramal`, con su línea, su ramal salvo en el alcance de una línea, y el `objeto`: la obra, instalación o actividad que cubre), fecha de emisión, vencimiento (el último día en que rige, posterior a la emisión), `avisoDiasAntes` (0 a 365, 30 por omisión) y documento de respaldo con huella. La empresa es la del usuario y la línea y el ramal tienen que estar en su alcance; el ramal tiene que ser de la línea.
- **Vigencia** (`estado`): `vigente`; `por_vencer` desde `avisoDiasAntes` días antes del vencimiento; `vencido` desde el día siguiente.
- **Renovación**: otra licencia sobre el mismo objeto (misma empresa, línea, ramal, alcance y objeto sin distinguir mayúsculas ni espacios). La renovada ya no avisa.
- **Tablero**: cada objeto con sus licencias; figura «sin permiso vigente» (`sin_permiso_vigente`) si ninguna rige hoy.
- La edición no cambia el documento ni la empresa; si cambian la línea o el ramal, la ubicación nueva también pasa por `exigir`.

## Legajos ambientales de terceros (REQ-AMB-014)

- **Legajo**: razón social, CUIT (con su dígito verificador; uno por CUIT en cada empresa, 409 si se repite) y tipo (`contratista`, `subcontratista`, `proveedor`, `explotador`), con línea y ramal si se acota a ellos. El CUIT no se edita.
- **Documentos del legajo**: `permiso`, `seguro` o `plan_de_gestion_ambiental`, con descripción, emisión opcional, vencimiento, `avisoDiasAntes` y documento de respaldo con huella. Solo se agregan: uno renovado es otro documento.
- **Habilitación**: habilitado ambientalmente solo si de cada tipo hay algún documento que rige hoy; si no, «no habilitado ambientalmente» con `faltantes` (tipos sin ningún documento) y `vencidos` (tipos con todos vencidos). El listado filtra por `habilitado` en SQL.
- **Asignación** a una obra, actividad o inmueble (con línea y ramal si los tiene, que también pasan por `exigir`): guarda la habilitación del momento; si no estaba habilitado, queda con `alerta: true` y se publica `ambiente.tercero-no-habilitado-asignado`. Filtrar las inspecciones de REQ-AMB-009 por contratista queda para T1-51.

## Pasivos detectados (REQ-AMB-006, REQ-AMB-007)

- **Pasivo detectado**: un pasivo ambiental detectado después de la TdP (contrato 19.5.1 a 19.5.3, 23.7 y 30.2.1). Línea, ramal, km de inicio y fin (el fin no antes que el inicio, los dos en el eje del ramal a la fecha de la detección), tipo del catálogo de la línea de base, descripción obligatoria y `detectadoEn` (ISO 8601 con zona horaria, en la TdP o después y no futuro). La empresa es la del usuario y la línea y el ramal tienen que estar en su alcance. Entra sin clasificar.
- **Coincidencias**: el alta y la lectura muestran `lineaDeBaseAprobada` (la última versión de la empresa en la línea con acto de la AC «aprobada»; una observada posterior no la deja sin efecto) y `coincidencias`: los pasivos de su contenido congelado del mismo ramal cuyo tramo queda a `toleranciaKm` o menos del detectado (`distanciaKm`, 0 si se superponen), del más cercano al más lejano. Es una propuesta: la clasificación la confirma una persona.
- **Clasificación** (`POST …/clasificacion` con `version`): una de `incluido_en_linea_de_base` (con `pasivoLineaBaseId`, un pasivo de la versión aprobada del mismo ramal; queda también la versión), `preexistente_no_conocido` o `generado_por_obras_o_servicios`, siempre con `fundamento`. Sin línea de base aprobada nada se clasifica como «incluido en la línea de base» (422). Se puede reclasificar con la versión vigente; cada clasificación queda en la auditoría (`clasificar`, con el antes y el después) y se publica.
- **Reloj del aviso** (REQ-AMB-007, contrato 19.5.1): «preexistente no conocido» abre un reloj que vence al final del vigésimo día hábil posterior a la fecha de detección (hora argentina), sin contar sábados, domingos ni feriados nacionales (`@crm/plazos`, calendario administrativo sin asuetos cargados). `reloj` muestra `venceEn` y `estado` (`en_curso`, `por_vencer` en el último cuarto del plazo, `vencido`). Si cambia la detección, cambia el vencimiento; reclasificado en otra clase, no hay reloj. La comunicación a la AC lo cumple (`estado: cumplido`).
- **Comunicación a la AC** (REQ-AMB-007, contrato 19.5.1; `POST …/:id/comunicacion` con `version`): solo de un `preexistente_no_conocido` (409 `pasivo-no-preexistente`) y una vez (409 `pasivo-ya-comunicado`). Lleva `texto` (hasta 8.000 caracteres), `enviadaEn` (ISO 8601 con zona, no futura ni anterior a la detección), `medio` (`mesa_de_entradas`, `expediente_electronico` o `correo_electronico`), `referencia` (la constancia de la entrega: número de nota o expediente) y hasta 20 `fotos` JPEG o PNG, que van al almacén antes de abrir la transacción con huella SHA-256 y bloqueo, bajo `ambiente/documentos/comunicaciones/<comunicación>/…`. Queda con la huella del texto (`textoHuella`), la de cada foto y la del conjunto (`huella`: SHA-256 del JSON canónico del pasivo, la huella del texto y las de las fotos en orden), el vencimiento del aviso a esa hora y su `cumplimiento`: `cumplido` si salió hasta el vencimiento, `cumplido_tarde` si no. Auditada (`comunicar-a-la-ac`) y publicada.
- **Eximición en riesgo** (`eximicionEnRiesgo`): un preexistente no conocido comunicado tarde, o con el reloj vencido sin comunicación. Es una marca: si la eximición del contrato 19.5.1 se pierde lo decide una persona (la tarea es `requiere_humano`).
- Comunicado, el pasivo no cambia su detección ni su clasificación (409 `pasivo-ya-comunicado`; la base también lo rechaza); el resto se corrige.
- La edición (`PATCH` con `version`) no cambia la clasificación ni la empresa; si cambian la línea o el ramal, la ubicación nueva también pasa por `exigir`, y un «incluido en la línea de base» no cambia de línea ni de ramal sin reclasificarlo antes (422).

## Remediación de los pasivos a cargo del concesionario (REQ-AMB-008)

- **A cargo del concesionario** (contrato 19.5.2 y 19.5.3; consulta 68): el pasivo detectado clasificado como `generado_por_obras_o_servicios`. El preexistente no conocido con la eximición en riesgo (aviso a la AC fuera de los 20 días hábiles, 19.5.1) queda marcado `eximicionEnRiesgo`, pero no pasa solo a cargo del concesionario: que pierda la eximición lo decide una persona, y sumarlo a `CLASIFICACIONES_A_CARGO` (`dominio/remediacion.ts`) queda pendiente de esa decisión.
- **Plan** (`POST /ambiente/remediaciones`): uno por pasivo detectado a cargo del concesionario (422 `pasivo-no-a-cargo` si no lo está, 409 `remediacion-existente` si ya tiene), con `responsable` (persona o área), `acciones`, `fechaComprometida` (no anterior a la detección ni posterior al fin de la concesión: se remedia antes de la reversión, 19.5.4) y `requiereInforme`. Es de la empresa del usuario y de la línea y el ramal de su pasivo, que tienen que estar en su alcance: un pasivo de otra empresa no existe para él (404) aunque lo vea. Entra `planificada`.
- **Estado**: `planificada` → `en_curso` (a mano, con `PATCH` y `version`) → `remediada` solo con el **cierre**. Un pasivo con plan no se reclasifica fuera de «a cargo del concesionario» (422). Si el pasivo cambia de línea o de ramal (con `exigir` sobre la ubicación nueva), el plan lo sigue en la misma transacción, auditado y publicado.
- **Cierre** (`POST …/:id/cierre` con `version`): `remediadoEl` (no anterior a la detección ni futuro), al menos una foto JPEG o PNG con fecha y posición de captura (EXIF o dispositivo, como en la línea de base) tomada después de la detección y, si el plan lo pide, un informe o análisis (PDF o imagen). Cada archivo va al almacén antes de abrir la transacción, con huella SHA-256 y bloqueo en modo compliance, bajo `ambiente/remediaciones/…` (fotos) y `ambiente/documentos/remediaciones/…` (documentos). El cierre es definitivo: lo remediado no cambia (409 `remediacion-cerrada`; la base también lo rechaza).
- **Vencida**: la fecha comprometida pasó sin remediar (desde el día siguiente, hora argentina). La lectura y el listado la muestran (`vencida`, y el filtro `vencida=true` en SQL). La tarea `ambiente.remediacion-vencida` deja la alerta una vez por plan y fecha comprometida (`avisos_remediacion`): una fecha nueva que también vence avisa otra vez.
- **Pasivos abiertos** (`GET …/pasivos-abiertos?linea=&corte=`): por línea, a una fecha de corte (hoy si no se pasa; no futura), los pasivos a cargo del concesionario según su clasificación vigente detectados hasta el fin de ese día y no remediados a esa fecha (sin plan, con plan abierto o remediados después), con su plan si ya existía al corte (`vencidaAlCorte`, `estadoActual`). Ordenados por ramal y km, hasta 2.000; `formato=csv` da un CSV con una fila por pasivo.

## Inspecciones, desvíos y acciones correctivas (REQ-AMB-009, REQ-AMB-013)

- **Inspección o monitoreo** (`POST /ambiente/inspecciones`; contrato 19.3.1 y 19.3.2, técnico 17.1.2, 19.2.4 y 25.4.1.4.1.1): `realizadaEl` (no futura), `responsable`, ubicación por `linea`, `ramal` y `km` (en el eje del ramal a esa fecha) con `sitio` `traza`, `obra` u `obrador` (y su `sitioNombre`), `ambito` (`obra`, `trafico` o `mantenimiento`), `aspecto` del catálogo versionado vigente a la fecha (`GET /ambiente/inspecciones/aspectos`; la versión queda en `catalogoVersion`), `resultado` (`conforme` o `no_conforme`), `observaciones` (obligatorias en un «no conforme») y al menos una evidencia (PDF, JPEG o PNG) que va al almacén antes de abrir la transacción, con huella SHA-256 y bloqueo, bajo `ambiente/inspecciones/<id>/`. `legajoId` vincula el legajo ambiental del contratista (REQ-AMB-014), de la empresa del usuario, y el listado filtra por él. La empresa es la del usuario; la línea y el ramal, de su alcance.
- **Desvío** (contrato 19.6.3): un «no conforme» abre uno en la misma transacción, con lo encontrado como descripción y la fecha de la inspección. Está `cerrado` cuando tiene al menos una acción y todas están cerradas; si no, `abierto`.
- **Acción correctiva** (`POST /ambiente/acciones-correctivas`; contrato 19.6.4): sobre un desvío de la empresa del usuario y en su alcance (si no, 404), con `analisisDeCausa`, `descripcion`, `responsable` y `fechaImplementacion` (no anterior al desvío). Entra `abierta` en la ronda 1; se edita solo abierta. `POST …/:id/implementacion` la pasa a `implementada` solo con evidencia de la ronda (422 sin ella, 409 `accion-no-abierta` si no está abierta). `POST …/:id/verificacion` registra fecha, autor (el usuario) y resultado sobre una implementada (409 `accion-no-implementada` si no): `eficaz` la cierra; `no_eficaz` (con observaciones) la reabre en la ronda siguiente, que se implementa con evidencia nueva. La base rechaza «implementada» sin evidencia de la ronda, «cerrada» sin una verificación eficaz de la ronda y cualquier cambio de una cerrada.
- **Vencida**: abierta con la fecha de implementación pasada (desde el día siguiente, hora argentina). La lectura y el listado la muestran (`vencida`, filtro `vencida=true` en SQL). La tarea `ambiente.accion-correctiva-vencida` deja la alerta una vez por acción y fecha (`avisos_accion_correctiva`).
- **Edición de la inspección** (`PATCH` con `version`): responsable, ubicación, ámbito y contratista. Lo constatado (fecha, aspecto, resultado y observaciones) y las evidencias no cambian (la base también lo rechaza). Si cambian la línea o el ramal, la ubicación nueva pasa por `exigir` y el desvío y sus acciones la siguen en la misma transacción, auditados y publicados.

## Incidentes ambientales desde los sucesos (REQ-AMB-010)

- **Origen** (técnico 2.1.1.1 inc. 5; SO-001 III.1.3; contrato 8.9.3 inc. 7): el suscriptor `ambiente.incidentes-desde-sucesos` (`crearSuscriptoresDeAmbiente({ concesion })` de `src/worker.ts`) escucha `sucesos.suceso-registrado` y `sucesos.suceso-actualizado` (versión 1) **por su nombre**, sin importar `@crm/sucesos`, y lee la foto del suceso con un esquema propio que tolera campos de más (`leerSucesoAmbiental` de `src/dominio/incidentes.ts`; ADR 0009 §3). Otra versión del evento se ignora. Un suceso de tipo `incendio_derrame`, o con la marca de incendio, derrame o daño ambiental, abre un incidente vinculado (`sucesoId`, `sucesoNumero`, `horaSuceso`) con la empresa, la línea, el ramal y el km del evento, y sus `origenes` (`incendio`, `derrame`, `dano_ambiental`, o `incendio_o_derrame` si el tipo no dice cuál). Que el incidente nazca del suceso es un diseño propio («Interpretación: validar con el asesor»).
- **Idempotente**: uno por suceso (único en la base). El mismo evento otra vez no cambia nada; un cambio del suceso suma los orígenes nuevos (nunca se pierde uno) y, si el evento es más nuevo que el último aplicado y el incidente sigue abierto, sigue su línea, ramal y km. Un evento ambiental mal formado hace fallar el handler (la cola lo reintenta y lo muestra); uno sin nada ambiental no se lee. El alta y los cambios quedan auditados con el actor `sistema:ambiente.incidentes-desde-sucesos`. Un incidente cerrado no cambia.
- **Evaluación del impacto** (`POST /ambiente/incidentes/:id/evaluacion` con `version`): magnitud (`baja`, `media`, `alta`; escala propia, «Interpretación: validar con el asesor»), componentes afectados y descripción, con quién y cuándo; se puede volver a evaluar mientras está abierto.
- **Medidas de contención** (`POST …/:id/medidas`): descripción, responsable, `aplicadaEl` (desde el día del suceso, no futura) y al menos una evidencia (PDF, JPEG o PNG) que va al almacén antes de abrir la transacción, con huella SHA-256 y bloqueo, bajo `ambiente/incidentes/<id>/medidas/<medida>/`. No se modifican.
- **Aviso del derrame a Seguridad del Trabajo** (Disposiciones de Seguridad Operativa X.3.5; `POST …/:id/aviso-a-seguridad`): `avisadoEn` (ISO 8601 con zona, no futura ni anterior al suceso), destinatario, medio y constancia (y, opcional, el documento que la respalda, con huella). Uno por incidente (409 `aviso-ya-registrado`); no se modifica. Un incidente con derrame muestra `avisoPendiente` hasta que se registra; el listado filtra `avisoPendiente=true`.
- **Cierre** (`POST …/:id/cierre` con `version`): necesita la evaluación; las medidas con su evidencia o, sin medidas, el `fundamento` de que no hacían falta; y, con derrame, el aviso. Si falta algo, 422 con el campo (`evaluacion`, `fundamento`, `avisoASeguridad`). Cerrado, nada cambia (409 `incidente-cerrado`).
- **Alcance**: la lectura y cada escritura cargan el incidente y llaman `exigir` (404 si es de otra empresa o de un ramal fuera del alcance); el listado filtra el alcance en SQL. Una versión vieja da 409 `conflicto`.

## Residuos y materiales peligrosos (REQ-AMB-011)

- **Retiro** (técnico 21.4.1 y 21.4.2, 25.2.10.17, 25.3.14 y 25.3.26.1; `POST /ambiente/residuos/retiros`): tipo del catálogo `tipos_residuo` (`GET /ambiente/residuos/tipos`, con su marca `peligroso`; un tipo nuevo se agrega con una migración), cantidad (mayor que 0, hasta tres decimales; «Números», más arriba) y unidad (`kg`, `t`, `m3`, `l`, `unidad`), origen (obra o actividad, línea, ramal y km en el eje del ramal a la fecha), `retiradoEl` (no futuro), transportista, destino de disposición final y, si lo hay, el manifiesto. Cada retiro guarda la marca de peligroso del catálogo. La empresa es la del usuario y la línea y el ramal tienen que estar en su alcance. Entra `abierto`. Qué tipos son peligrosos es lectura propia: el pliego no cita la ley de residuos peligrosos («Interpretación: validar con el asesor»).
- **Edición** (`PATCH` con `version`): solo abierto; un tipo nuevo trae su marca de peligroso; si cambian la línea o el ramal, la ubicación nueva también pasa por `exigir`.
- **Cierre** (`POST …/:id/cierre` con `version`): `dispuestoEl` (no anterior al retiro ni futuro) y el certificado de disposición final (PDF o imagen), que va al almacén antes de abrir la transacción, con huella SHA-256 y bloqueo, bajo `ambiente/documentos/residuos/<id>/…`. Un retiro **peligroso no se cierra sin el certificado** (422 en `certificado`; la base también lo rechaza); uno no peligroso, con o sin él. El cierre es definitivo (409 `retiro-cerrado`; la base rechaza cualquier cambio).
- **Totales** (`GET /ambiente/residuos/totales`): suma de la cantidad y cantidad de retiros por tipo, origen (línea, ramal y obra) y período (`periodo=mes` o `anio` del retiro), siempre por unidad (no se suman kilos con litros); `por` elige las dimensiones (todas si no se pasa). Filtra por `desde`, `hasta`, `linea`, `ramal`, `tipo` y `peligroso`, y por el alcance en SQL. Hasta 2.000 filas (`completo: false` si hubo más).

## Gestión social (REQ-AMB-012)

- **Reuniones, convenios y permisos de paso** (contrato 19.1.1, 19.3.1 y 19.6.8; `POST /ambiente/gestion-social/registros`): `clase` (`reunion`, `convenio`, `permiso_de_paso`), `fecha` (de la reunión o la firma, no futura), línea, ramal y km en el eje, `partes` (de 1 a 30, sin repetir), `asunto` y el documento con su `clase` (`acta` o `minuta` de una reunión, `convenio`, `permiso` o `convenio` de un permiso de paso), con huella en el almacén. Un convenio o un permiso de paso puede tener `venceEl` (posterior a la firma) y `avisoDiasAntes` (0 a 365, 30 por omisión): la lectura muestra su `vigencia` y la tarea `ambiente.vencimiento-de-documentos` avisa antes y al vencer. Una reunión no vence. La edición no cambia la clase ni el documento (la base lo rechaza).
- **Reclamos de la comunidad** (normas de desempeño de la IFC, contrato 1.1.1.151; `POST /ambiente/gestion-social/reclamos`): `recibidoEl` (no futuro), línea, ramal y km en el eje, reclamante, contacto opcional, `canal` (`presencial`, `telefono`, `correo`, `nota`, `redes_sociales`, `otro`) y descripción. Al recibirlo queda su plazo (`plazoDias`, el configurado en `plazoDeRespuestaDeReclamosDias`) y `responderAntesDel`; ninguno se corrige.
- **Estado**: `recibido` → `en_tratamiento` (a mano, `PATCH`) → `respondido` solo con la **respuesta fechada** (`POST …/:id/respuesta` con `respuesta` y `respondidoEl`, no anterior a la recepción ni futura; una sola vez, 409 si ya la tiene) → `cerrado` (a mano). Un cambio no permitido da 409 `estado-de-reclamo-no-permitido`; lo cerrado no cambia.
- **Alerta**: sin respuesta desde el día siguiente a `responderAntesDel`, la lectura lo muestra `vencido` (el listado filtra `vencido` en SQL) y la tarea `ambiente.vencimiento-de-documentos` deja la alerta una vez por reclamo y plazo (`avisos_reclamo`), auditada y publicada. El registro de reclamos y el plazo por omisión son lectura propia de las normas de la IFC, que el contrato adopta sin detallar («Interpretación: validar con el asesor»).
- **Alcance**: la lectura y cada escritura cargan el registro o el reclamo y llaman `exigir` (404 si es de otra empresa o de un ramal fuera del alcance), también sobre la ubicación nueva si se mueve; los listados filtran el alcance en SQL. Lo publicado de un reclamo no lleva el reclamante ni el contacto.

## Pedidos de información de la AC (REQ-AMB-017)

- **Pedido** (contrato 19.6.8 y 24.1.5; anexo IV 5.5: 1.000 UP por día si no se presenta; `POST /ambiente/pedidos-de-informacion`): `recibidoEn` (ISO 8601 con zona, no futuro), `requirente` (área o funcionario de la AC), `referencia` opcional (nota o expediente), `asunto` y `plazo` (`cantidad` de 1 a 365 y `unidad` `dias_habiles` o `dias_corridos`), con `linea` y `ramal` si se acota a ellos (un ramal lleva su línea; sin ninguno es de toda la empresa). La empresa es la del usuario; la línea y el ramal, de su alcance.
- **Reloj**: vence al final del último día del plazo contado desde el día siguiente a la recepción, hora argentina (`@crm/plazos`, calendario administrativo sin asuetos cargados: en hábiles no cuenta sábados, domingos ni feriados nacionales; en corridos, si el último cae en un inhábil pasa al hábil siguiente, contrato 1.2.1.15). `reloj` muestra `venceEn` y `estado` (`en_curso`, `por_vencer` en el último cuarto del plazo, `vencido`, o `cumplido` con la respuesta enviada); el listado filtra `vencido` en SQL (`true`: plazo pasado sin respuesta; `false`: en curso o respondido). Corregir la recepción o el plazo recalcula el vencimiento.
- **Documentos de la respuesta** (`POST …/:id/documentos`): uno subido para el pedido (`origen: subido`, con `clase` `mapa`, `foto`, `convenio`, `permiso`, `acta`, `minuta` u `otro` y el archivo, que va al almacén antes de abrir la transacción con huella SHA-256 y bloqueo, bajo `ambiente/documentos/pedidos/<pedido>/…`) o uno del repositorio del módulo (`foto_linea_base`, `registro_social` o `licencia` con `origenId`: la clase sale del registro y el archivo es el mismo, con su clave, versión y huella). El registro tiene que estar en el alcance del usuario (si no, 404) y ser de la empresa del pedido (si no, 422 `documento-de-otra-empresa`). Cada documento queda vinculado al pedido con su descripción, quién y cuándo; no cambia ni se borra (la base lo rechaza) y el mismo archivo no se vincula dos veces (409 `documento-ya-vinculado`).
- **Respuesta** (`POST …/:id/respuesta` con `version`): `texto`, `enviadaEn` (ISO 8601 con zona, no futura ni anterior a la recepción), `medio` y `referencia` (la constancia de la entrega), como la comunicación de un pasivo. Sale con los documentos vinculados al pedido (al menos uno: si no, 422 `respuesta-sin-documentos`), una vez (409 `pedido-ya-respondido`). Queda con la huella del texto, la de cada documento y la del conjunto (`huella`: SHA-256 del JSON canónico del pedido, la huella del texto y la de cada documento), el vencimiento a esa hora y su `cumplimiento` (`cumplido` o `cumplido_tarde`). Auditada (`responder`) y publicada.
- **Después del envío**: los documentos de la respuesta no se reemplazan ni se suman (409 `pedido-ya-respondido`; la base rechaza el `UPDATE` de un documento vinculado y el alta de uno en un pedido respondido) y no cambian la recepción ni el plazo (409; la base también lo rechaza); el resto del pedido se corrige.
- **Alcance**: la lectura y cada escritura cargan el pedido y llaman `exigir` (404 si es de otra empresa o de un ramal fuera del alcance), también sobre la ubicación nueva si se mueve; el listado filtra el alcance en SQL. Una versión vieja da 409 `conflicto`. Lo publicado no lleva el requirente.

## Exportación de los antecedentes (REQ-AMB-021)

- `GET /ambiente/exportacion?formato=csv|json` exporta con `exportarEsquema` de `@crm/db` (T1-56) cada tabla del esquema `ambiente` en un archivo abierto (CSV o JSON) y `manifiesto.json` con la huella SHA-256 de cada uno; la respuesta trae el manifiesto y los archivos con su contenido en UTF-8, para guardarlos tal cual y verificarlos con `verificarExportacion`. Las filas de las fotos y los documentos llevan la clave, la versión y la huella de su archivo en el almacén.
- **Alcance** (contrato 7.2.10.2): cada tabla se filtra en SQL con `condicionDeAlcance` de `@crm/db` armada con `filtroDeAlcance` del usuario (`filtrosDeAmbiente` en `src/aplicacion/exportacion.ts`): las raíces por su empresa, línea y ramal; las versiones de la línea de base, sus actos y avisos por empresa y línea; el SGAS por empresa (quien está restringido a algunas líneas o ramales no los recibe, como en la lectura); las tablas hijas por su camino hasta la raíz (las fotos, por su punto o su pasivo); los catálogos, enteros. Una tabla nueva sin filtro hace fallar la exportación: quien la agrega, agrega su filtro.
- **Datos reservados**: lo marcado con el comentario `reservado` en la migración no sale (opción por omisión de T1-56): quien reclama, su contacto y las columnas de «Textos que la auditoría no copia» (Ley 25.326). El manifiesto lo lista en `excluidos`. El módulo no tiene una exportación con los reservados: para eso está la exportación completa (`apps/worker`).
- **Auditoría**: cada exportación queda en la auditoría (`exportar` sobre `ambiente.exportacion`) con el alcance, el formato, lo excluido y la huella de cada archivo. Las huellas van en claro porque esos archivos nunca llevan lo reservado, tampoco la huella de un texto reservado; una exportación con los reservados tendría que usar el compromiso con sal de T1-501.

## Textos que la auditoría no copia (REQ-PLA-003)

La auditoría no se corrige y sale entera en la exportación final (Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; ADR 0015). Un texto que puede nombrar a una persona se guarda en `ambiente.textos_de_la_auditoria` y el registro auditado lleva «[reservado]» en su lugar y, en `textosGuardados`, dónde estaba (`campo`, por ejemplo `partes[0]`) y el id de la fila (`tau_…`). `antes` y `despues` llevan cada uno sus ids, así que al editar no se pierde el valor anterior, tampoco el de un registro cargado antes de la tabla. Ninguna ruta muestra la tabla.

Todo caso de uso que audita uno de estos registros llama `auditarSinTextos` (`src/aplicacion/textosDeLaAuditoria.ts`), en la transacción del cambio y después de escribirlo. La lista es `RESERVADOS_EN_LA_AUDITORIA` (`src/dominio/textosEnLaAuditoria.ts`), y cada columna de origen está marcada `reservado`:

| Registro | Va a la tabla |
| --- | --- |
| Reclamo | reclamante, contacto, descripción y respuesta |
| Reunión, convenio o permiso | partes y asunto |
| Versión del SGAS | responsable |
| Licencia | objeto |
| Legajo | razón social, CUIT, la descripción de cada documento y el objeto de cada asignación |
| Inspección | responsable, nombre de la obra o del obrador y la descripción de cada evidencia |
| Acción correctiva | análisis de causa, descripción, responsable, la descripción de cada evidencia y las observaciones de la verificación |
| Remediación | responsable, acciones y la descripción de cada evidencia |
| Incidente | descripción del impacto; descripción, responsable y evidencias de cada medida; destinatario y constancia del aviso |
| Retiro de residuos | obra, transportista y destino |
| Pedido de información | requirente, asunto, la descripción de cada documento y el texto de la respuesta |
| Pasivo detectado | el texto de la comunicación a la AC |

Quedan en claro, con una ayuda en el campo que pide no escribir nombres ni datos de personas: los fundamentos, las observaciones técnicas (la descripción de un punto o de un pasivo, lo encontrado en una inspección, las del acto de la AC y las del cierre de una remediación), la autoridad y el número de una licencia, las normas del SGAS y los números de nota, expediente o manifiesto. También la huella SHA-256 de cada foto y de cada documento: es de un archivo, no de un texto.

### Huellas de lo enviado a la AC

Con la huella de un texto corto se prueban nombres hasta que una da igual, y con la del conjunto también, porque lo demás que entra en ella está a la vista (Ley 25.326, art. 4). Por eso `texto_huella` y `huella` de `comunicaciones_pasivo` y de `respuestas_pedido_informacion` están marcadas `reservado`: quedan enteras con el envío, como prueba de qué se envió, las muestra la API a quien ve el registro, y no salen sin los reservados.

La auditoría y el evento llevan `huellasGuardadas`: el id de una fila de `ambiente.huellas_de_la_auditoria` (`hau_…`, una por envío, con una sal de 32 bytes al azar) y un compromiso. La tabla entera es reservada. Para probar qué se envió: `huellasGuardadas.compromiso` tiene que ser el SHA-256 de estos renglones, cada uno terminado en un salto de línea: `crm-compromiso-de-huellas-v1`, la sal, `conjunto=<huella>` y `texto=<huella>` (el formato de T1-501, en `src/dominio/compromisoDeHuellas.ts`); y `texto` tiene que ser el SHA-256 del texto. El envío hecho antes de la tabla tiene su fila desde la primera vez que su registro se vuelve a auditar.

## Envíos con archivos (REQ-PLA-003)

El almacén no deja borrar (técnico 17.2.2; ADR 0002) y una foto puede mostrar personas (Ley 25.326, art. 9): todo archivo que llega tiene que tener algo que lo nombre, también si el alta falla después. `guardarConArchivos` (`src/aplicacion/envios.ts`, T1-665) hace siempre lo mismo:

1. **Anota y confirma** el envío (`ambiente.envios_con_archivos`: el id de lo que se va a crear, quién y cuándo) y cada archivo (`ambiente.cargas_de_archivos`: su id, su clave en el almacén, su tamaño y su huella). No se audita: tiene que quedar aunque la auditoría esté ocupada (503 `auditoria-ocupada`).
2. **Sube** cada archivo a su clave, fuera de toda transacción.
3. **Guarda, audita y publica** en una transacción.

**`Idempotency-Key`** (un UUID; otra cosa, 400). La cola del teléfono manda la misma en cada reintento. No se guarda: queda su huella y, con ella como llave, un HMAC del contenido (`src/dominio/envios.ts`). Así se sabe si llegó otra cosa, y sin la clave nadie puede probar qué decía la descripción (Ley 25.326): por eso ninguna de las dos columnas es `reservado`.

| Con la misma clave | Respuesta |
| --- | --- |
| El mismo envío, que no se había guardado | Usa el mismo id y las mismas claves, sube solo lo que falte y guarda: 201 |
| El mismo envío, ya guardado | 201 con el registro como está hoy; no guarda, no audita y no sube nada. También si se guardó redondeado antes de T1-683: los números se controlan después de buscarlo |
| El mismo envío, ya guardado, que después pasó a una línea o un ramal que esa persona no ve | 204 sin cuerpo ni `Location`: la cola lo da por enviado y no se muestra nada del registro (contrato 7.2.10.2) |
| El mismo envío, de quien ya no puede escribir ahí | El rechazo de siempre, esté guardado o no: 403 sin el rol, 404 sin el ramal que mandó |
| El mismo envío, que se está guardando en ese momento | 503 `envio-en-curso`: la cola lo reintenta |
| Otras fotos, otro orden, otros datos u otra alta | 422 `clave-de-idempotencia-usada`, sin nada de lo anterior. No anota ni sube |
| Otra persona, o la misma en otra empresa | Es un envío nuevo: no se cruza ni se sabe que la clave existe |

Si en la clave anotada hay un archivo que no es el del envío (otra huella, otro tipo, otro tamaño o sin bloqueo), 409 `archivo-del-envio-distinto`. Sin `Idempotency-Key` también se anota, pero cada pedido es un envío nuevo. La credencial de la API necesita `s3:GetObject`, `s3:GetObjectRetention` y `s3:ListBucket`, para `consultar`: sin el último, S3 contesta 403 y no 404 por una clave que falta, y el reintento de un envío a medio subir daría siempre 500.

**Las fotos se controlan antes de anotar:** con una que no es una imagen (415) no se sube ninguna. Con una que pasa del máximo (413) tampoco, si la app le pasa al módulo `tamanoMaximoDeArchivo`, el mismo máximo del almacén. Es optativa: sin ella la rechaza el almacén al subirla, y las anteriores quedan subidas y anotadas. La API todavía no la pasa (T1-677).

**Alcance:** los puntos y los pasivos de la línea de base, que son lo que se carga sin conexión. Las demás altas con archivos todavía suben sin anotar; `src/aplicacion/envios.test.ts` las lista y falla si aparece otra.

**Lo que se anotó y no se usó.** El archivo puede estar en el almacén o no haber llegado: lo dice `consultar(clave)`. Se deja pasar el tiempo de un reintento antes de darlo por abandonado.

```sql
select e.empresa_id, e.enviado_por, e.anotado_en, e.operacion, e.registro_id, c.clave, c.huella
  from ambiente.cargas_de_archivos c
  join ambiente.envios_con_archivos e on e.id = c.envio_id
 where not exists (select 1 from ambiente.fotos_linea_base f where f.id = c.id)
   and e.anotado_en < now() - interval '1 day'
 order by e.anotado_en;
```

## Avisos de vencimiento

La tarea `ambiente.vencimiento-de-documentos` avisa de cada licencia, cada documento de legajo y cada convenio o permiso de paso con vencimiento que entra en su anticipación (`por_vencer`) y que vence (`vencido`), una sola vez por documento y estado (`avisos_vencimiento`), auditado y publicado. No avisa de uno renovado (otro posterior que vence después sobre el mismo objeto, o del mismo tipo en el mismo legajo).

## Rutas

| Ruta | Permiso | Qué hace |
| --- | --- | --- |
| `GET /ambiente/linea-de-base/puntos` | leer `ambiente.punto-linea-base` | Listado filtrado por el alcance en SQL (`filtroDeAlcance`), por `linea` y `ramal`, paginado por id (`despuesDe`, `limite` hasta 200) |
| `POST /ambiente/linea-de-base/puntos` | escribir `ambiente.punto-linea-base` | Alta con fotos; la empresa es la del usuario y la línea y el ramal tienen que estar en su alcance |
| `GET /ambiente/linea-de-base/puntos/:id` | leer `ambiente.punto-linea-base` | Detalle con fotos y coordenadas; 404 si no existe o es de otro alcance |
| `PATCH /ambiente/linea-de-base/puntos/:id` | escribir `ambiente.punto-linea-base` | Edición con `version` (409 si es vieja); la empresa no cambia y la ubicación nueva también pasa por `exigir` |
| `GET`, `POST /ambiente/linea-de-base/pasivos`, `GET`, `PATCH /ambiente/linea-de-base/pasivos/:id` | `ambiente.pasivo-linea-base` | Lo mismo para los pasivos; el listado también filtra por `tipo` |
| `GET /ambiente/linea-de-base/pasivos/exportacion` | leer `ambiente.pasivo-linea-base` | Exportación por `linea` (obligatoria) y `ramal`, filtrada por el alcance en SQL, con las coordenadas de inicio y fin y las fotos (huella, clave, versión, hora y posición). `formato=csv` da un CSV con una fila por foto; hasta 2.000 pasivos |
| `GET /ambiente/linea-de-base/versiones` | leer `ambiente.version-linea-base` | Versiones sin el contenido, filtradas por el alcance en SQL y por `linea`, paginadas por id |
| `POST /ambiente/linea-de-base/versiones` | escribir `ambiente.version-linea-base` | Congela la línea `linea` de la empresa del usuario (201 nueva, 200 si no cambió nada, 422 si está vacía) |
| `GET /ambiente/linea-de-base/versiones/:id` | leer `ambiente.version-linea-base` | Versión con su contenido congelado y el acto de la AC; 404 si no existe o es de otro alcance |
| `POST /ambiente/linea-de-base/versiones/:id/acto-de-la-ac` | escribir `ambiente.version-linea-base` | Acto de la AC con `version` (409 si es vieja, si la versión no se presentó o si la AC ya se expidió) |
| `POST /ambiente/linea-de-base/versiones/:id/presentacion` | escribir `ambiente.version-linea-base` | Presentación a la AC con fecha, medio y constancia y, si se adjunta, el acuse con huella; la versión pasa a `presentada` (409 si ya se presentó, hay una posterior o la AC ya se expidió) |
| `GET /ambiente/sgas/versiones` | leer `ambiente.sgas` | Versiones del SGAS filtradas por el alcance en SQL, por empresa y número, paginadas |
| `POST /ambiente/sgas/versiones` | escribir `ambiente.sgas` | Versión nueva con su documento en base64 (PDF o imagen); la empresa es la del usuario |
| `GET /ambiente/sgas/versiones/vigente` | leer `ambiente.sgas` | La versión que regía en `fecha` (hoy) para `empresa` (la del usuario); 404 si ninguna o fuera del alcance |
| `GET /ambiente/sgas/versiones/:id` | leer `ambiente.sgas` | Una versión con su presentación; 404 si no existe o es de otro alcance |
| `POST /ambiente/sgas/versiones/:id/presentacion` | escribir `ambiente.sgas` | Presentación a la AC con fecha, medio y constancia; 409 si ya se presentó o hay una versión posterior |
| `GET /ambiente/licencias` | leer `ambiente.licencia` | Licencias con su vigencia, filtradas por el alcance en SQL, por `linea` y `ramal`, paginadas por id |
| `POST /ambiente/licencias` | escribir `ambiente.licencia` | Alta con su documento; la empresa es la del usuario y la línea y el ramal tienen que estar en su alcance |
| `GET /ambiente/licencias/tablero` | leer `ambiente.licencia` | Objetos con su situación (`situacion` filtra «sin permiso vigente»), por `linea`, paginados por clave |
| `GET`, `PATCH /ambiente/licencias/:id` | `ambiente.licencia` | Lectura y edición con `version` (409 si es vieja); la ubicación nueva también pasa por `exigir` |
| `GET /ambiente/legajos` | leer `ambiente.legajo` | Legajos con su habilitación, filtrados por el alcance y por `tipo`, `habilitado` y `linea` en SQL |
| `POST /ambiente/legajos` | escribir `ambiente.legajo` | Alta; la empresa es la del usuario (409 si el CUIT ya tiene legajo en la empresa) |
| `GET`, `PATCH /ambiente/legajos/:id` | `ambiente.legajo` | Legajo con sus documentos y asignaciones; edición con `version`, sin el CUIT |
| `POST /ambiente/legajos/:id/documentos` | escribir `ambiente.legajo` | Agrega un permiso, seguro o plan con su vencimiento y documento; devuelve el legajo |
| `POST /ambiente/legajos/:id/asignaciones` | escribir `ambiente.legajo` | Asigna el tercero; con `alerta: true` si no estaba habilitado ambientalmente |
| `GET /ambiente/pasivos-detectados` | leer `ambiente.pasivo-detectado` | Pasivos detectados con su clasificación y su reloj, filtrados por el alcance en SQL y por `linea`, `ramal` y `clasificacion` (o `sin_clasificar`), paginados por id |
| `POST /ambiente/pasivos-detectados` | escribir `ambiente.pasivo-detectado` | Alta sin clasificar; devuelve la línea de base aprobada y las coincidencias. La empresa es la del usuario y la línea y el ramal tienen que estar en su alcance |
| `GET`, `PATCH /ambiente/pasivos-detectados/:id` | `ambiente.pasivo-detectado` | Lectura con las coincidencias; edición con `version` (409 si es vieja), sin la clasificación; la ubicación nueva también pasa por `exigir` |
| `POST /ambiente/pasivos-detectados/:id/clasificacion` | escribir `ambiente.pasivo-detectado` | Clasifica (o reclasifica) con `version` y fundamento; 422 si no cumple |
| `POST /ambiente/pasivos-detectados/:id/comunicacion` | escribir `ambiente.pasivo-detectado` | Comunica a la AC el preexistente no conocido con hora, constancia y huellas del texto y las fotos; una vez |
| `GET /ambiente/remediaciones` | leer `ambiente.remediacion` | Planes de remediación filtrados por el alcance en SQL y por `linea`, `ramal`, `estado` y `vencida`, paginados por id |
| `POST /ambiente/remediaciones` | escribir `ambiente.remediacion` | Abre el plan de un pasivo detectado a cargo del concesionario, de la empresa del usuario y en su alcance |
| `GET /ambiente/remediaciones/pasivos-abiertos` | leer `ambiente.remediacion` | Pasivos abiertos a cargo del concesionario por `linea` (obligatoria) a la fecha `corte`, filtrados por el alcance en SQL; `formato=csv` |
| `GET`, `PATCH /ambiente/remediaciones/:id` | `ambiente.remediacion` | Plan con su pasivo y su evidencia; edición con `version` (409 si es vieja o si ya está remediado) |
| `POST /ambiente/remediaciones/:id/cierre` | escribir `ambiente.remediacion` | Cierre con fotos con huella e informe o análisis si el plan lo pide; pasa a `remediada` |
| `GET /ambiente/inspecciones` | leer `ambiente.inspeccion` | Inspecciones filtradas por el alcance en SQL y por `linea`, `ramal`, `legajoId` (contratista), `ambito`, `aspecto`, `resultado`, `sitio`, `desde` y `hasta`, paginadas por id |
| `POST /ambiente/inspecciones` | escribir `ambiente.inspeccion` | Alta con evidencias con huella; un «no conforme» abre el desvío |
| `GET /ambiente/inspecciones/aspectos` | leer `ambiente.inspeccion` | Catálogo de aspectos vigente a `fecha` (hoy si no se pasa) |
| `GET`, `PATCH /ambiente/inspecciones/:id` | `ambiente.inspeccion` | Inspección con sus evidencias y su desvío; edición con `version` de responsable, ubicación, ámbito y contratista |
| `GET /ambiente/desvios` | leer `ambiente.desvio` | Desvíos filtrados por el alcance en SQL y por `linea`, `ramal` y `estado`, paginados por id |
| `GET /ambiente/desvios/:id` | leer `ambiente.desvio` | Desvío con sus acciones correctivas |
| `GET /ambiente/acciones-correctivas` | leer `ambiente.accion-correctiva` | Acciones filtradas por el alcance en SQL y por `desvioId`, `linea`, `ramal`, `estado` y `vencida`, paginadas por id |
| `POST /ambiente/acciones-correctivas` | escribir `ambiente.accion-correctiva` | Crea la acción sobre un desvío de la empresa del usuario y en su alcance |
| `GET`, `PATCH /ambiente/acciones-correctivas/:id` | `ambiente.accion-correctiva` | Acción con su evidencia y sus verificaciones; edición de una abierta con `version` |
| `POST /ambiente/acciones-correctivas/:id/implementacion` | escribir `ambiente.accion-correctiva` | Pasa a `implementada` con evidencia de la ronda |
| `POST /ambiente/acciones-correctivas/:id/verificacion` | escribir `ambiente.accion-correctiva` | Verificación de eficacia: `eficaz` la cierra, `no_eficaz` la reabre |
| `GET /ambiente/incidentes` | leer `ambiente.incidente` | Incidentes ambientales filtrados por el alcance en SQL y por `linea`, `ramal`, `estado`, `origen`, `avisoPendiente` y `sucesoId`, paginados por id |
| `GET /ambiente/incidentes/:id` | leer `ambiente.incidente` | Incidente con sus medidas, su evidencia y el aviso a Seguridad del Trabajo; 404 si no existe o es de otro alcance |
| `POST /ambiente/incidentes/:id/evaluacion` | escribir `ambiente.incidente` | Evaluación del impacto con `version` |
| `POST /ambiente/incidentes/:id/medidas` | escribir `ambiente.incidente` | Medida de contención con evidencia con huella |
| `POST /ambiente/incidentes/:id/aviso-a-seguridad` | escribir `ambiente.incidente` | Aviso del derrame a Seguridad del Trabajo con hora y constancia; uno por incidente |
| `POST /ambiente/incidentes/:id/cierre` | escribir `ambiente.incidente` | Cierre con la evidencia de las medidas o el fundamento; con derrame, después del aviso |
| `GET /ambiente/residuos/tipos` | leer `ambiente.retiro-residuo` | Catálogo de tipos de residuo con su marca de peligroso |
| `GET /ambiente/residuos/totales` | leer `ambiente.retiro-residuo` | Totales por tipo, origen y período, por unidad, filtrados por el alcance en SQL |
| `GET /ambiente/residuos/retiros` | leer `ambiente.retiro-residuo` | Retiros filtrados por el alcance en SQL y por `linea`, `ramal`, `tipo`, `peligroso`, `estado`, `desde` y `hasta`, paginados por id |
| `POST /ambiente/residuos/retiros` | escribir `ambiente.retiro-residuo` | Alta; la empresa es la del usuario y la línea y el ramal tienen que estar en su alcance |
| `GET`, `PATCH /ambiente/residuos/retiros/:id` | `ambiente.retiro-residuo` | Retiro con su disposición y su certificado; edición de uno abierto con `version` |
| `POST /ambiente/residuos/retiros/:id/cierre` | escribir `ambiente.retiro-residuo` | Disposición final; el peligroso, con certificado con huella |
| `GET /ambiente/gestion-social/registros` | leer `ambiente.registro-social` | Reuniones, convenios y permisos filtrados por el alcance en SQL y por `linea`, `ramal`, `clase`, `desde`, `hasta` y `vencenHasta`, paginados por id |
| `POST /ambiente/gestion-social/registros` | escribir `ambiente.registro-social` | Alta con su documento; la empresa es la del usuario |
| `GET`, `PATCH /ambiente/gestion-social/registros/:id` | `ambiente.registro-social` | Registro con su documento y su vigencia; edición con `version`, sin la clase ni el documento |
| `GET /ambiente/gestion-social/reclamos` | leer `ambiente.reclamo` | Reclamos filtrados por el alcance en SQL y por `linea`, `ramal`, `estado`, `vencido`, `desde` y `hasta`, paginados por id |
| `POST /ambiente/gestion-social/reclamos` | escribir `ambiente.reclamo` | Recepción con el plazo configurado; la empresa es la del usuario |
| `GET`, `PATCH /ambiente/gestion-social/reclamos/:id` | `ambiente.reclamo` | Reclamo con su plazo y su respuesta; edición y estado a mano con `version` |
| `POST /ambiente/gestion-social/reclamos/:id/respuesta` | escribir `ambiente.reclamo` | Respuesta fechada: pasa a `respondido` |
| `GET /ambiente/pedidos-de-informacion` | leer `ambiente.pedido-informacion` | Pedidos de la AC con su reloj y sus documentos, filtrados por el alcance en SQL y por `linea`, `ramal` y `vencido`, paginados por id |
| `POST /ambiente/pedidos-de-informacion` | escribir `ambiente.pedido-informacion` | Registro con fecha, requirente y plazo; abre el reloj. La empresa es la del usuario |
| `GET`, `PATCH /ambiente/pedidos-de-informacion/:id` | `ambiente.pedido-informacion` | Pedido con su reloj y los documentos de la respuesta; corrección con `version` (recalcula el vencimiento) |
| `POST /ambiente/pedidos-de-informacion/:id/documentos` | escribir `ambiente.pedido-informacion` | Vincula a la respuesta un documento subido o uno del módulo, con su huella |
| `POST /ambiente/pedidos-de-informacion/:id/respuesta` | escribir `ambiente.pedido-informacion` | Envía la respuesta con hora, constancia y huellas; cumple el reloj y cierra los documentos |
| `GET /ambiente/exportacion` | leer `ambiente.exportacion` | Antecedentes ambientales del alcance del usuario en CSV o JSON con el manifiesto de huellas, sin datos reservados; auditada |

## Datos

- Todo registro del esquema rechaza `DELETE` y `TRUNCATE` en la base (`ambiente.rechazar_borrado()`, migración `0001-inalterabilidad.sql`) y lleva `conservar_hasta`: fin de la concesión más 10 años (contrato 24.3.3, REQ-AMB-021). Cada tabla nueva de registros lleva los dos triggers y esa columna.
- Cada tabla lleva `empresa_id` y, puntos y pasivos, `linea` y `ramal`, con índice (contrato 7.2.10.2). La base rechaza el cambio de `empresa_id` (`ambiente.empresa_inmutable()`) y cualquier `UPDATE` de una foto (`ambiente.rechazar_cambio()`).
- `crm_app` tiene `select`, `insert` y `update` sobre puntos, pasivos y versiones, y `select` e `insert` sobre fotos, actos de la AC y avisos del reloj. Las versiones, los actos y los avisos llevan `empresa_id` y `linea`, con índice; la base rechaza cambiar el contenido congelado de una versión, el estado de una versión sobre la que la AC ya se expidió y cualquier `UPDATE` de un acto o un aviso (migración `0003-versiones-de-la-linea-de-base.sql`).

- El ciclo de las versiones de la línea de base (migración `0013-ciclo-de-las-versiones-ante-la-ac.sql`, T1-95): una versión nace `congelada` y sin presentar; pasa a `presentada` solo con su presentación registrada en `presentaciones_ac` con la misma fecha, y a `aprobada` u `observada` solo con el acto de la AC de ese resultado; el estado no vuelve atrás (42501). El acto de la AC exige la presentación registrada de esa versión y no puede ser anterior al día argentino de la presentación (23514).
- Los documentos con vencimiento (migración `0004-documentos-con-vencimiento.sql`): `versiones_sgas`, `licencias` y `legajos_ambientales` llevan `empresa_id` (las licencias también `linea` y `ramal`; los legajos, si los tienen) con índice; la base rechaza cambiar el documento de respaldo (`ambiente.documento_inmutable()`), cualquier cambio de una versión del SGAS salvo su presentación, una sola vez (`ambiente.version_sgas_inmutable()`), y cualquier `UPDATE` de los documentos de legajo, las asignaciones y los avisos. `crm_app` tiene `select`, `insert` y `update` sobre las versiones del SGAS, las licencias y los legajos, y `select` e `insert` sobre el resto.
- Los pasivos detectados (migración `0005-pasivos-detectados.sql`): `pasivos_detectados` lleva `empresa_id`, `linea` y `ramal` con índice, la clasificación con su fundamento, quién y cuándo, el pasivo y la versión vinculados y `aviso_vence_en`; la base exige que una clasificación lleve fundamento, que solo el «incluido» lleve pasivo vinculado y que solo el «preexistente no conocido» lleve vencimiento del aviso, y rechaza el cambio de empresa. `crm_app` tiene `select`, `insert` y `update`.
- La remediación (migración `0006-remediacion-de-pasivos.sql`): `remediaciones_pasivos` (una por pasivo detectado) y `avisos_remediacion` llevan `empresa_id`, `linea` y `ramal` con índice, y `evidencias_remediacion`, `empresa_id`. La base exige que «remediada» lleve fecha, autor y hora del cierre (y solo ella), que una foto de evidencia lleve su captura, un aviso por plan y fecha comprometida, rechaza el cambio de empresa, cualquier cambio de un plan remediado salvo seguir la línea y el ramal de su pasivo (`ambiente.remediacion_cerrada_inmutable()`) y cualquier `UPDATE` de la evidencia y los avisos. `crm_app` tiene `select`, `insert` y `update` sobre los planes, y `select` e `insert` sobre el resto.
- Las inspecciones, los desvíos y las acciones correctivas (migración `0007-inspecciones-y-desvios.sql`): `aspectos_inspeccion` es el catálogo versionado (una versión nueva se agrega con una migración, con su `vigente_desde`; nadie lo modifica). `inspecciones_ambientales`, `desvios_ambientales` (uno por inspección), `acciones_correctivas` y `avisos_accion_correctiva` llevan `empresa_id`, `linea` y `ramal` con índice; `evidencias_inspeccion`, `evidencias_accion_correctiva` y `verificaciones_eficacia` (una por acción y ronda), `empresa_id`. La base exige el aspecto del catálogo, el hallazgo de un «no conforme» y el nombre de una obra u obrador; rechaza el cambio de empresa, de lo constatado en una inspección (`ambiente.inspeccion_constatada_inmutable()`), de un desvío salvo su ubicación, «implementada» sin evidencia de la ronda, «cerrada» sin verificación eficaz y el cambio de una acción cerrada (`ambiente.accion_correctiva_con_respaldo()`), y cualquier `UPDATE` de evidencias, verificaciones y avisos. `crm_app` tiene `select` sobre el catálogo; `select`, `insert` y `update` sobre inspecciones, desvíos y acciones; y `select` e `insert` sobre el resto.
- Los incidentes ambientales (migración `0008-incidentes-ambientales.sql`): `incidentes_ambientales` (uno por `suceso_id`, sin clave foránea al esquema de sucesos) lleva `empresa_id`, `linea` y `ramal` con índice, la evaluación (completa o ausente) y el cierre; `medidas_contencion`, `evidencias_medida_contencion` y `avisos_seguridad_trabajo` (uno por incidente), `empresa_id`. La base rechaza el cambio de empresa y de lo que vino del suceso (id, número, hora), que un origen se pierda, cualquier cambio de un incidente cerrado y el cierre sin evaluación, con una medida sin evidencia, sin medidas ni fundamento o, con derrame, sin el aviso (`ambiente.incidente_ambiental_con_respaldo()`), y cualquier `UPDATE` de medidas, evidencias y avisos. `crm_app` tiene `select`, `insert` y `update` sobre los incidentes, y `select` e `insert` sobre el resto.
- Los residuos y la gestión social (migración `0009-residuos-y-gestion-social.sql`): `tipos_residuo` es el catálogo con la marca de peligroso (nadie lo modifica). `retiros_residuos`, `registros_sociales`, `reclamos_comunidad` y `avisos_reclamo` llevan `empresa_id`, `linea` y `ramal` con índice. La base exige el tipo del catálogo, el cierre completo y, en un retiro peligroso cerrado, el certificado (`peligroso_cerrado_con_certificado`); el documento de la clase que corresponde y el vencimiento solo en un convenio o permiso; la respuesta completa de un reclamo respondido y su plazo desde la recepción. Rechaza el cambio de empresa, de un retiro cerrado (`ambiente.retiro_cerrado_inmutable()`), de la clase o el documento de un registro social, de la recepción, el plazo o la respuesta de un reclamo y de un reclamo cerrado (`ambiente.reclamo_inmutable()`), y cualquier `UPDATE` de los avisos. `avisos_vencimiento` acepta la clase `registro_social`. `crm_app` tiene `select` sobre el catálogo; `select`, `insert` y `update` sobre retiros, registros y reclamos; y `select` e `insert` sobre los avisos.
- Los pedidos de información (migración `0010-pedidos-de-informacion.sql`): `pedidos_informacion` lleva `empresa_id`, `linea` y `ramal` (los dos opcionales, el ramal con su línea) con índice, el plazo y su vencimiento (`vence_en`, posterior a la recepción); `documentos_pedido_informacion`, `empresa_id` y el pedido, con el origen (y su `origen_id`, salvo un documento subido) y el archivo, uno por pedido y archivo. La base rechaza el cambio de empresa de un pedido y cualquier `UPDATE` de un documento vinculado. `crm_app` tiene `select`, `insert` y `update` sobre los pedidos, y `select` e `insert` sobre los documentos. La misma migración marca como `reservado` el reclamante y el contacto de los reclamos.
- Las presentaciones a la AC (migración `0011-presentaciones-a-la-ac.sql`): `presentaciones_ac` lleva `empresa_id` y, la de la línea de base, `linea`, con índice; una por versión (de la línea de base o del SGAS, nunca las dos), con la huella de lo presentado y el acuse completo o ausente. La base rechaza cualquier `UPDATE`, una versión de la línea de base `presentada` sin `presentada_en` (`presentada_con_fecha`) y el cambio de `presentada_en` una vez fijado (`ambiente.presentacion_unica()`). `crm_app` tiene `select` e `insert`.
- Los envíos a la AC (migración `0012-comunicaciones-a-la-ac.sql`): `comunicaciones_pasivo` (una por pasivo detectado) y `respuestas_pedido_informacion` (una por pedido) llevan `empresa_id`, `linea` y `ramal` (los del pasivo o el pedido) con índice, el texto con su huella, las fotos o los documentos enviados (JSON con su huella), la huella del conjunto, la hora, el medio, la constancia, el vencimiento a esa hora y `a_tiempo` (que la base exige coherente con los dos). La base rechaza cualquier `UPDATE` de un envío, cambiar la clasificación, la detección o el vencimiento de un pasivo comunicado (`ambiente.pasivo_comunicado_inmutable()`), la recepción, el plazo o el vencimiento de un pedido respondido (`ambiente.pedido_respondido_inmutable()`) y vincular un documento a un pedido respondido (`ambiente.respuesta_enviada_cerrada()`). `crm_app` tiene `select` e `insert`.
- Los textos que la auditoría no copia (migración `0015-textos-de-la-auditoria.sql`, T1-498): `textos_de_la_auditoria` lleva `empresa_id`, el recurso y el campo de la auditoría, el texto (marcado `reservado`), quién hizo el cambio y cuándo, con índice por empresa y recurso. La base rechaza cualquier `UPDATE`. `crm_app` tiene `select` e `insert`. La misma migración marca `reservado` las columnas de donde salen esos textos; no toca ninguna fila, ningún evento ni ningún registro de auditoría. Agrega también `huellas_de_la_auditoria`: `empresa_id`, el recurso, la sal (única) y las dos huellas de cada envío a la AC (`texto` y `conjunto`), con los mismos permisos y la misma inmutabilidad; la tabla entera está marcada `reservado`.
- Los envíos con archivos (migración `0016-envios-con-archivos.sql`, T1-665): `envios_con_archivos` lleva `empresa_id`, quién lo mandó, la huella de la clave de idempotencia (única por empresa y persona; la clave no se guarda), el id de lo que crea y el sello del contenido; `cargas_de_archivos`, `empresa_id`, el envío, el lugar, la clave del almacén (única), el tipo, el tamaño y la huella. La base rechaza cualquier `UPDATE`. `crm_app` tiene `select` e `insert`. En la exportación con alcance salen como los registros de toda la empresa.
- Los archivos de respaldo van al almacén antes de abrir la transacción, bajo `ambiente/documentos/…`, con clave única y bloqueo en modo compliance; el registro guarda clave, versión, huella SHA-256, tipo y tamaño.

## Eventos que publica

Cada evento se publica con `publicar(trx, { tipo, version, datos })` de `@crm/eventos`, dentro de la transacción del caso de uso. Los tipos de TypeScript están en `src/contratos.ts` (`EVENTOS_DE_AMBIENTE`). Un suscriptor de otro módulo valida los datos con su propio esquema y tolera campos de más (ADR 0009 §3); un cambio incompatible sube la versión y convive con la anterior hasta que todos los suscriptores migran.

Ningún evento lleva datos personales, salvo los que declara reservados, ni el contenido de las fotos: de cada foto va su id, su huella y su hora de captura. Las fechas van en ISO 8601 con zona horaria, salvo `relevadoEl` y `conservarHasta` (`AAAA-MM-DD`). Los km son números con tres decimales.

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

### `ambiente.linea-de-base-congelada` · versión 1

Lo publica cada versión nueva de la línea de base (REQ-AMB-003). Lo usa la presentación a la AC (T1-78). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `versionId` | string | Id de la versión (`vlb_…`) |
| `empresaId` | string | Empresa dueña |
| `linea` | string | Línea (la versión abarca todos sus ramales) |
| `numero` | number | Número correlativo de la versión en la línea, desde 1 |
| `huella` | string | SHA-256 del JSON canónico del contenido |
| `cantidadDePuntos`, `cantidadDePasivos`, `cantidadDeFotos` | number | Lo que se congeló |
| `congeladaEn` | string | ISO 8601 con zona horaria |
| `conservarHasta` | string | Fin de la concesión más 10 años (`AAAA-MM-DD`) |

Reservados: ninguno.

### `ambiente.acto-de-la-ac-sobre-la-linea-de-base-registrado` · versión 1

Lo publica el registro del acto de la AC sobre una versión (REQ-AMB-003). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `actoId` | string | Id del acto (`aac_…`) |
| `versionId` | string | Versión sobre la que se expidió |
| `empresaId` | string | Empresa dueña |
| `linea` | string | Línea |
| `numero` | number | Número de la versión |
| `huella` | string | Huella de la versión |
| `resultado` | `aprobada` \| `observada` | Lo que resolvió la AC |
| `fecha` | string | Fecha del acto (`AAAA-MM-DD`) |
| `referencia` | string | Nota o resolución de la AC |

Reservados: ninguno.

### `ambiente.reloj-de-la-linea-de-base-avisado` · versión 1

Lo publica la tarea `ambiente.reloj-de-la-linea-de-base` cuando la línea de base de una empresa en una línea llega al aviso o a la TdP sin versión presentada (REQ-AMB-003; anexo IV 5.5). Una vez por estado. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `empresaId` | string | Empresa dueña |
| `linea` | string | Línea |
| `estado` | `por_vencer` \| `vencido` | Estado del reloj al avisar |
| `vence` | string | La TdP configurada (ISO 8601) |

Reservados: ninguno.

### `ambiente.version-del-sgas-registrada` · versión 1

Lo publica cada versión nueva del SGAS (REQ-AMB-004). Lo usa la presentación a la AC (T1-78). Sin el responsable (dato personal). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `versionId` | string | Id de la versión (`sga_…`) |
| `empresaId` | string | Empresa dueña |
| `numero` | number | Correlativo en la empresa, desde 1 |
| `vigenteDesde` | string | Desde cuándo rige (`AAAA-MM-DD`) |
| `normasDeReferencia` | string[] | Normas de referencia |
| `huella` | string | SHA-256 del documento de respaldo |
| `conservarHasta` | string | Fin de la concesión más 10 años (`AAAA-MM-DD`) |

Reservados: ninguno.

### `ambiente.reloj-del-sgas-avisado` · versión 1

Lo publica la tarea `ambiente.reloj-del-sgas` cuando una empresa llega al aviso o a la TdP sin versión del SGAS presentada (REQ-AMB-004; anexo IV 5.5). Una vez por estado. Datos: `empresaId` (string), `estado` (`por_vencer` \| `vencido`) y `vence` (string: la TdP configurada, ISO 8601).

Reservados: ninguno.

### `ambiente.linea-de-base-presentada-a-la-ac` · versión 1

Lo publica la presentación a la AC de una versión de la línea de base (REQ-AMB-003). Sin quién la registró. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `presentacionId` | string | Id de la presentación (`pre_…`) |
| `versionId` | string | Versión presentada (`vlb_…`) |
| `empresaId` | string | Empresa dueña |
| `linea` | string | Línea |
| `numero` | number | Número de la versión |
| `huella` | string | Huella de lo presentado: la del contenido congelado |
| `presentadaEn` | string | Cuándo se entregó a la AC (ISO 8601) |
| `medio` | `mesa_de_entradas` \| `expediente_electronico` \| `correo_electronico` | Cómo se entregó |
| `referencia` | string | Constancia de la entrega: número de nota o expediente |
| `aTiempo` | boolean | Si se presentó antes de la TdP |
| `documentoHuella` | string \| null | SHA-256 del acuse de recibo, si se adjuntó |

Reservados: ninguno.

### `ambiente.sgas-presentado-a-la-ac` · versión 1

Lo publica la presentación a la AC de una versión del SGAS (REQ-AMB-004). Datos: los de `ambiente.linea-de-base-presentada-a-la-ac` sin `linea` (el SGAS es de toda la empresa), con `versionId` (`sga_…`) y `huella`, la del documento del SGAS.

Reservados: ninguno.

### `ambiente.licencia-ambiental-registrada` · versión 2

Lo publica el alta de una licencia o permiso (REQ-AMB-005). Desde la versión 2 no lleva el objeto, que puede nombrar a una persona (T1-498). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `licenciaId` | string | Id de la licencia (`lic_…`) |
| `empresaId` | string | Empresa dueña |
| `linea` | string | Línea |
| `ramal` | string \| null | Ramal; `null` si cubre toda la línea |
| `alcance` | `obra` \| `instalacion` \| `linea` \| `ramal` | Alcance |
| `autoridad`, `numero` | string | Autoridad emisora y número |
| `emitidaEl`, `venceEl` | string | Emisión y último día en que rige (`AAAA-MM-DD`) |
| `avisoDiasAntes` | number | Anticipación del aviso |
| `huella` | string | SHA-256 del documento de respaldo |
| `conservarHasta` | string | Fin de la concesión más 10 años (`AAAA-MM-DD`) |

Reservados: ninguno.

### `ambiente.licencia-ambiental-actualizada` · versión 2

Lo publica cada edición de una licencia. Datos: los mismos de `ambiente.licencia-ambiental-registrada`, ya con el cambio, más `cambios` (string[]: `autoridad`, `numero`, `alcance.tipo`, `alcance.linea`, `alcance.ramal`, `alcance.objeto`, `emitidaEl`, `venceEl`, `avisoDiasAntes`) y `version` (number).

Reservados: ninguno.

### `ambiente.legajo-ambiental-registrado` · versión 1

Lo publica el alta de un legajo ambiental (REQ-AMB-014). Sin la razón social ni el CUIT (el tercero puede ser una persona humana). Datos: `legajoId` (`leg_…`), `empresaId`, `linea` y `ramal` (string \| null), `tipo` (`contratista` \| `subcontratista` \| `proveedor` \| `explotador`) y `conservarHasta`.

Reservados: ninguno.

### `ambiente.legajo-ambiental-actualizado` · versión 1

Lo publica cada edición de un legajo. Datos: los mismos de `ambiente.legajo-ambiental-registrado`, ya con el cambio, más `cambios` (string[]) y `version` (number).

Reservados: ninguno.

### `ambiente.documento-de-legajo-agregado` · versión 1

Lo publica cada permiso, seguro o plan de gestión ambiental agregado a un legajo. Datos: `documentoId` (`dlg_…`), `legajoId`, `empresaId`, `linea` y `ramal` (del legajo, string \| null), `tipo` (`permiso` \| `seguro` \| `plan_de_gestion_ambiental`), `emitidoEl` (string \| null), `venceEl`, `huella` y `habilitado` (boolean: la habilitación del tercero con este documento).

Reservados: ninguno.

### `ambiente.legajo-ambiental-asignado` · versión 2

Lo publica cada asignación de un tercero a una obra, actividad o inmueble (REQ-AMB-014). Desde la versión 2 no lleva el objeto, que puede nombrar a una persona (T1-498). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `asignacionId` | string | Id de la asignación (`asg_…`) |
| `legajoId` | string | Legajo del tercero |
| `empresaId` | string | Empresa dueña |
| `linea`, `ramal` | string \| null | Ubicación de la obra, actividad o inmueble |
| `destino` | `obra` \| `actividad` \| `inmueble` | A qué se asignó |
| `habilitado` | boolean | Habilitación ambiental al asignarlo |
| `faltantes`, `vencidos` | string[] | Tipos de documento sin cargar y vencidos |

Reservados: ninguno.

### `ambiente.tercero-no-habilitado-asignado` · versión 2

La alerta de REQ-AMB-014: lo publica la asignación de un tercero no habilitado ambientalmente, además de `ambiente.legajo-ambiental-asignado`. Datos: los mismos de `ambiente.legajo-ambiental-asignado`.

Reservados: ninguno.

### `ambiente.vencimiento-de-documento-avisado` · versión 1

Lo publica la tarea `ambiente.vencimiento-de-documentos` cuando una licencia, un documento de legajo o un convenio o permiso de paso entra en su anticipación o vence (REQ-AMB-005, REQ-AMB-012 y REQ-AMB-014). Una vez por documento y estado. Datos: `clase` (`licencia` \| `documento_legajo` \| `registro_social`), `documentoId`, `empresaId`, `linea` y `ramal` (string \| null), `estado` (`por_vencer` \| `vencido`) y `venceEl` (`AAAA-MM-DD`).

Reservados: ninguno.

### `ambiente.pasivo-detectado-registrado` · versión 1

Lo publica el alta de un pasivo detectado después de la TdP (REQ-AMB-006). Lo usan la comunicación a la AC (T1-79) y la remediación (REQ-AMB-008). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `pasivoDetectadoId` | string | Id del pasivo detectado (`pdt_…`) |
| `empresaId`, `linea`, `ramal` | string | Empresa dueña y ubicación |
| `kmInicio`, `kmFin` | number | Tramo |
| `tipo` | `basural` \| `rezago_de_infraestructura` \| `derrame` \| `otro` | Catálogo de la línea de base |
| `descripcion` | string | Lo que se detectó |
| `detectadoEn` | string | ISO 8601 con zona horaria |
| `clasificacion` | `incluido_en_linea_de_base` \| `preexistente_no_conocido` \| `generado_por_obras_o_servicios` \| null | `null` mientras nadie lo clasificó |
| `pasivoLineaBaseId`, `versionLineaBaseId` | string \| null | Solo de un «incluido»: el pasivo vinculado y la versión aprobada |
| `avisoVenceEn` | string \| null | Solo de un «preexistente no conocido»: vencimiento del aviso a la AC (ISO 8601) |
| `conservarHasta` | string | Fin de la concesión más 10 años (`AAAA-MM-DD`) |

Reservados: ninguno.

### `ambiente.pasivo-detectado-actualizado` · versión 1

Lo publica cada edición de un pasivo detectado. Datos: los mismos de `ambiente.pasivo-detectado-registrado`, ya con el cambio, más `cambios` (string[]) y `version` (number).

Reservados: ninguno.

### `ambiente.pasivo-detectado-clasificado` · versión 1

Lo publica cada clasificación o reclasificación de un pasivo detectado (REQ-AMB-006); si es «preexistente no conocido», con el vencimiento del aviso (REQ-AMB-007). Datos: los mismos de `ambiente.pasivo-detectado-registrado`, con la clasificación nueva, más `clasificacionAnterior` (la de antes o `null`), `fundamento` (string) y `version` (number).

Reservados: ninguno.

### `ambiente.remediacion-de-pasivo-planificada` · versión 1

Lo publica la apertura del plan de remediación de un pasivo a cargo del concesionario (REQ-AMB-008). Sin el responsable ni las acciones (el responsable puede ser una persona). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `remediacionId` | string | Id del plan (`rem_…`) |
| `pasivoDetectadoId` | string | El pasivo detectado que se remedia |
| `empresaId`, `linea`, `ramal` | string | Empresa dueña y ubicación (las del pasivo) |
| `fechaComprometida` | string | Último día comprometido para remediar (`AAAA-MM-DD`) |
| `requiereInforme` | boolean | Si el cierre pide un informe o análisis |
| `estado` | `planificada` \| `en_curso` \| `remediada` | Estado del plan |
| `conservarHasta` | string | Fin de la concesión más 10 años (`AAAA-MM-DD`) |

Reservados: ninguno.

### `ambiente.remediacion-de-pasivo-actualizada` · versión 1

Lo publica cada edición de un plan, y el traslado del plan cuando su pasivo cambia de línea o de ramal. Datos: los mismos de `ambiente.remediacion-de-pasivo-planificada`, ya con el cambio, más `cambios` (string[]: `responsable`, `acciones`, `fechaComprometida`, `requiereInforme`, `estado`, `linea`, `ramal`) y `version` (number).

Reservados: ninguno.

### `ambiente.pasivo-remediado` · versión 1

Lo publica el cierre de la remediación con su evidencia (REQ-AMB-008). Datos: los mismos de `ambiente.remediacion-de-pasivo-planificada`, con `estado` `remediada`, más `remediadoEl` (`AAAA-MM-DD`), `evidencias` (`{ evidenciaId, clase, huella, tomadaEn }[]`: `clase` es `foto`, `informe` o `analisis`; `tomadaEn`, la hora de captura de una foto o `null`) y `version` (number).

Reservados: ninguno.

### `ambiente.remediacion-de-pasivo-vencida` · versión 1

La alerta de REQ-AMB-008: lo publica la tarea `ambiente.remediacion-vencida` cuando la fecha comprometida de un plan pasa sin remediar, una vez por plan y fecha comprometida. Datos: `remediacionId`, `pasivoDetectadoId`, `empresaId`, `linea`, `ramal` y `fechaComprometida` (`AAAA-MM-DD`).

Reservados: ninguno.

### `ambiente.inspeccion-ambiental-registrada` · versión 1

Lo publica el alta de una inspección o monitoreo (REQ-AMB-009). La de una obra (`sitio` `obra`) es la que el libro de obra (módulo OBR) toma de este evento. Sin el responsable (puede ser una persona). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `inspeccionId` | string | Id de la inspección (`ins_…`) |
| `empresaId`, `linea`, `ramal` | string | Empresa dueña y ubicación |
| `km` | number | Kilómetro en el ramal |
| `sitio` | `traza` \| `obra` \| `obrador` | Dónde |
| `sitioNombre` | string \| null | La obra o el obrador; `null` en la traza |
| `realizadaEl` | string | Fecha de la inspección (`AAAA-MM-DD`) |
| `ambito` | `obra` \| `trafico` \| `mantenimiento` | Ámbito (contrato 19.3.1) |
| `catalogoVersion`, `aspecto` | number, string | Versión del catálogo y código del aspecto |
| `resultado` | `conforme` \| `no_conforme` | Resultado |
| `observaciones` | string \| null | Lo encontrado |
| `legajoId` | string \| null | Legajo ambiental del contratista inspeccionado |
| `desvioId` | string \| null | El desvío que abrió un «no conforme» |
| `evidencias` | `{ evidenciaId, huella }[]` | Cada evidencia con su SHA-256 |
| `conservarHasta` | string | Fin de la concesión más 10 años (`AAAA-MM-DD`) |

Reservados: `sitioNombre` (puede llevar el nombre de una persona). Ninguna entrega externa ni la exportación final sin los reservados lo lleva.

### `ambiente.inspeccion-ambiental-actualizada` · versión 1

Lo publica cada edición de una inspección. Datos: los mismos de `ambiente.inspeccion-ambiental-registrada`, ya con el cambio, más `cambios` (string[]: `responsable`, `linea`, `ramal`, `km`, `sitio`, `sitioNombre`, `ambito`, `legajoId`) y `version` (number).

Reservados: `sitioNombre` (puede llevar el nombre de una persona). Ninguna entrega externa ni la exportación final sin los reservados lo lleva.

### `ambiente.desvio-ambiental-abierto` · versión 1

Lo publica el alta de una inspección «no conforme» (REQ-AMB-013). Datos: `desvioId`, `inspeccionId`, `empresaId`, `linea`, `ramal`, `aspecto`, `detectadoEl` (`AAAA-MM-DD`) y `conservarHasta`.

Reservados: ninguno.

### `ambiente.desvio-ambiental-actualizado` · versión 1

Lo publica el traslado del desvío cuando su inspección cambia de línea o de ramal. Datos: los mismos de `ambiente.desvio-ambiental-abierto`, ya con el cambio, más `cambios` (string[]: `linea`, `ramal`) y `version` (number).

Reservados: ninguno.

### `ambiente.accion-correctiva-creada` · versión 1

Lo publica el alta de una acción correctiva (REQ-AMB-013). Sin el responsable ni los textos. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `accionId` | string | Id de la acción (`acc_…`) |
| `desvioId` | string | El desvío de origen |
| `empresaId`, `linea`, `ramal` | string | Empresa dueña y ubicación (las del desvío) |
| `fechaImplementacion` | string | Plazo de implementación (`AAAA-MM-DD`) |
| `estado` | `abierta` \| `implementada` \| `cerrada` | Estado |
| `ronda` | number | La implementación en curso: sube con cada verificación «no eficaz» |
| `conservarHasta` | string | Fin de la concesión más 10 años (`AAAA-MM-DD`) |

Reservados: ninguno.

### `ambiente.accion-correctiva-actualizada` · versión 1

Lo publica cada edición de una acción abierta, y su traslado cuando la inspección del desvío cambia de línea o de ramal. Datos: los mismos de `ambiente.accion-correctiva-creada`, ya con el cambio, más `cambios` (string[]: `analisisDeCausa`, `descripcion`, `responsable`, `fechaImplementacion`, `linea`, `ramal`) y `version` (number).

Reservados: ninguno.

### `ambiente.accion-correctiva-implementada` · versión 1

Lo publica la implementación con su evidencia. Datos: los mismos de `ambiente.accion-correctiva-creada`, con `estado` `implementada`, más `implementadaEl` (`AAAA-MM-DD`), `evidencias` (`{ evidenciaId, huella }[]`) y `version` (number).

Reservados: ninguno.

### `ambiente.eficacia-de-accion-correctiva-verificada` · versión 1

Lo publica cada verificación de eficacia. Datos: los mismos de `ambiente.accion-correctiva-creada`, con el estado y la ronda que quedan (`cerrada` si fue eficaz; `abierta` y la ronda siguiente si no), más `verificacionId`, `rondaVerificada` (number), `verificadaEl` (`AAAA-MM-DD`), `resultado` (`eficaz` \| `no_eficaz`) y `version` (number).

Reservados: ninguno.

### `ambiente.accion-correctiva-vencida` · versión 1

La alerta de REQ-AMB-013: lo publica la tarea `ambiente.accion-correctiva-vencida` cuando la fecha de implementación de una acción abierta pasa sin implementarla, una vez por acción y fecha. Datos: `accionId`, `desvioId`, `empresaId`, `linea`, `ramal` y `fechaImplementacion` (`AAAA-MM-DD`).

Reservados: ninguno.

### `ambiente.incidente-ambiental-abierto` · versión 1

Lo publica el suscriptor `ambiente.incidentes-desde-sucesos` cuando un suceso con incendio, derrame o daño ambiental abre el incidente (REQ-AMB-010). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `incidenteId` | string | Id del incidente (`iam_…`) |
| `sucesoId`, `sucesoNumero` | string | El suceso de origen |
| `empresaId`, `linea`, `ramal` | string | Empresa dueña y ubicación, las del suceso |
| `km` | number | Kilómetro en el ramal |
| `horaSuceso` | string | Hora del suceso (ISO 8601) |
| `origenes` | (`incendio` \| `derrame` \| `dano_ambiental` \| `incendio_o_derrame`)[] | Por qué se abrió |
| `requiereAvisoASeguridad` | boolean | Hubo derrame: va el aviso inmediato a Seguridad del Trabajo |
| `estado` | `abierto` \| `cerrado` | Estado |
| `conservarHasta` | string | Fin de la concesión más 10 años (`AAAA-MM-DD`) |

Reservados: ninguno.

### `ambiente.incidente-ambiental-actualizado` · versión 1

Lo publica el suscriptor cuando un cambio del suceso suma orígenes o mueve el incidente abierto. Datos: los mismos de `ambiente.incidente-ambiental-abierto`, ya con el cambio, más `cambios` (string[]: `linea`, `ramal`, `km`, `origenes`) y `version` (number).

Reservados: ninguno.

### `ambiente.impacto-de-incidente-evaluado` · versión 1

Lo publica cada evaluación del impacto. Sin la descripción. Datos: los de `ambiente.incidente-ambiental-abierto` más `magnitud` (`baja` \| `media` \| `alta`), `componentes` (string[]) y `version` (number).

Reservados: ninguno.

### `ambiente.medida-de-contencion-registrada` · versión 1

Lo publica cada medida de contención. Sin la descripción ni el responsable. Datos: los de `ambiente.incidente-ambiental-abierto` más `medidaId`, `aplicadaEl` (`AAAA-MM-DD`), `evidencias` (`{ evidenciaId, huella }[]`) y `version` (number).

Reservados: ninguno.

### `ambiente.derrame-avisado-a-seguridad-del-trabajo` · versión 1

Lo publica el registro del aviso a Seguridad del Trabajo (Disposiciones de Seguridad Operativa X.3.5). Sin el destinatario ni la constancia. Datos: los de `ambiente.incidente-ambiental-abierto` más `avisoId`, `avisadoEn` (ISO 8601), `medio` (`telefono` \| `correo` \| `radio` \| `nota` \| `presencial`), `documentoHuella` (string \| null) y `version` (number).

Reservados: ninguno.

### `ambiente.incidente-ambiental-cerrado` · versión 1

Lo publica el cierre. Datos: los de `ambiente.incidente-ambiental-abierto` con `estado` `cerrado`, más `cerradoEn` (ISO 8601), `conFundamento` (boolean: se cerró sin medidas, con el fundamento de que no hacían falta), `medidas` (number) y `version` (number).

Reservados: ninguno.

### `ambiente.retiro-de-residuo-registrado` · versión 2

Lo publica el alta de un retiro de residuos (REQ-AMB-011). Desde la versión 2 no lleva la obra, el transportista ni el destino, que pueden nombrar a una persona (T1-498). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `retiroId` | string | Id del retiro (`rre_…`) |
| `empresaId`, `linea`, `ramal` | string | Empresa dueña y origen |
| `km` | number | Kilómetro de origen en el ramal |
| `tipo` | string | Código del catálogo de tipos de residuo |
| `peligroso` | boolean | La marca del catálogo al registrar el retiro |
| `cantidad` | number | Cantidad retirada, con hasta tres decimales |
| `unidad` | `kg` \| `t` \| `m3` \| `l` \| `unidad` | Unidad de la cantidad |
| `retiradoEl` | string | Fecha del retiro (`AAAA-MM-DD`) |
| `manifiesto` | string \| null | Manifiesto o remito de transporte |
| `estado` | `abierto` \| `cerrado` | Estado |
| `conservarHasta` | string | Fin de la concesión más 10 años (`AAAA-MM-DD`) |

Reservados: ninguno.

### `ambiente.retiro-de-residuo-actualizado` · versión 2

Lo publica la edición de un retiro abierto. Datos: los de `ambiente.retiro-de-residuo-registrado`, más `cambios` y `version`.

Reservados: ninguno.

### `ambiente.retiro-de-residuo-cerrado` · versión 2

Lo publica el cierre con la disposición final (REQ-AMB-011). Datos: los de `ambiente.retiro-de-residuo-registrado` (con `estado: cerrado`), más `dispuestoEl` (`AAAA-MM-DD`) y `certificadoHuella` (SHA-256 del certificado de disposición final; siempre presente en un peligroso, `null` si uno no peligroso se cerró sin certificado).

Reservados: ninguno.

### `ambiente.registro-social-registrado` · versión 1

Lo publica el alta de una reunión, un convenio o un permiso de paso (REQ-AMB-012). No lleva las partes ni el asunto, que pueden nombrar personas. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `registroId` | string | Id del registro (`rgs_…`) |
| `empresaId`, `linea`, `ramal` | string | Empresa dueña y ubicación |
| `km` | number | Kilómetro en el ramal |
| `clase` | `reunion` \| `convenio` \| `permiso_de_paso` | Qué es |
| `fecha` | string | Fecha de la reunión o la firma (`AAAA-MM-DD`) |
| `venceEl` | string \| null | Último día en que rige un convenio o permiso (`AAAA-MM-DD`) |
| `avisoDiasAntes` | number | Anticipación del aviso de vencimiento |
| `documentoClase` | `acta` \| `minuta` \| `convenio` \| `permiso` | El documento que lo respalda |
| `huella` | string | SHA-256 del documento |
| `conservarHasta` | string | Fin de la concesión más 10 años (`AAAA-MM-DD`) |

Reservados: ninguno.

### `ambiente.registro-social-actualizado` · versión 1

Lo publica la edición de un registro. Datos: los de `ambiente.registro-social-registrado`, más `cambios` y `version`.

Reservados: ninguno.

### `ambiente.reclamo-de-la-comunidad-recibido` · versión 1

Lo publica la recepción de un reclamo (REQ-AMB-012). No lleva el reclamante ni el contacto. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `reclamoId` | string | Id del reclamo (`rcl_…`) |
| `empresaId`, `linea`, `ramal` | string | Empresa dueña y ubicación |
| `km` | number | Kilómetro en el ramal |
| `recibidoEl` | string | Fecha de recepción (`AAAA-MM-DD`) |
| `canal` | `presencial` \| `telefono` \| `correo` \| `nota` \| `redes_sociales` \| `otro` | Cómo llegó |
| `estado` | `recibido` \| `en_tratamiento` \| `respondido` \| `cerrado` | Estado |
| `responderAntesDel` | string | Último día para responder (`AAAA-MM-DD`) |
| `respondidoEl` | string \| null | Fecha de la respuesta (`AAAA-MM-DD`) |
| `conservarHasta` | string | Fin de la concesión más 10 años (`AAAA-MM-DD`) |

Reservados: ninguno.

### `ambiente.reclamo-de-la-comunidad-actualizado` · versión 1

Lo publica la edición de un reclamo o el cambio de su estado a mano. Datos: los de `ambiente.reclamo-de-la-comunidad-recibido`, más `cambios` y `version`.

Reservados: ninguno.

### `ambiente.reclamo-de-la-comunidad-respondido` · versión 1

Lo publica la respuesta fechada (REQ-AMB-012). Datos: los de `ambiente.reclamo-de-la-comunidad-recibido`, con `estado: respondido` y `respondidoEl`.

Reservados: ninguno.

### `ambiente.reclamo-de-la-comunidad-sin-respuesta` · versión 1

La alerta de REQ-AMB-012: lo publica la tarea `ambiente.vencimiento-de-documentos` cuando un reclamo sigue sin respuesta pasado su plazo, una vez por reclamo y plazo. Datos: `reclamoId`, `empresaId`, `linea`, `ramal`, `recibidoEl` y `responderAntesDel` (`AAAA-MM-DD`).

Reservados: ninguno.

### `ambiente.pedido-de-informacion-registrado` · versión 1

Lo publica el registro de un pedido de información de la AC (REQ-AMB-017). Datos: `pedidoId`, `empresaId`, `linea` y `ramal` (string \| null), `recibidoEn` y `venceEn` (ISO 8601 con zona), `referencia` (string \| null), `plazo` (`{ cantidad, unidad }`) y `conservarHasta`. No lleva el requirente.

Reservados: ninguno.

### `ambiente.pedido-de-informacion-actualizado` · versión 1

Lo publica la corrección de un pedido. Datos: los de `ambiente.pedido-de-informacion-registrado` más `cambios` (los campos que cambiaron) y `version`.

Reservados: ninguno.

### `ambiente.documento-agregado-al-pedido-de-informacion` · versión 1

Lo publica cada documento que se vincula a la respuesta de un pedido (REQ-AMB-017). Datos: `pedidoId`, `documentoId`, `empresaId`, `linea` y `ramal` (string \| null), `clase`, `origen`, `origenId` (string \| null) y `huella` (SHA-256 del archivo).

Reservados: ninguno.

### `ambiente.pasivo-preexistente-comunicado-a-la-ac` · versión 2

Lo publica la comunicación a la AC del pasivo preexistente no conocido (REQ-AMB-007, contrato 19.5.1). Datos: `pasivoDetectadoId`, `comunicacionId`, `empresaId`, `linea`, `ramal`, `enviadaEn` y `avisoVenceEn` (ISO 8601 con zona), `medio`, `referencia` (número de nota o expediente), `huellasGuardadas` (`{ id, compromiso }`: la fila de `ambiente.huellas_de_la_auditoria` y el compromiso con sal), `fotos` (la huella de cada foto, en orden), `cumplimiento` (`cumplido` o `cumplido_tarde`) y `eximicionEnRiesgo` (boolean). No lleva el texto y, desde la versión 2, tampoco su huella ni la del conjunto (T1-498).

Reservados: ninguno.

### `ambiente.respuesta-a-pedido-de-informacion-enviada` · versión 2

Lo publica el envío de la respuesta a un pedido de información de la AC (REQ-AMB-017). Datos: `pedidoId`, `respuestaId`, `empresaId`, `linea` y `ramal` (string \| null), `enviadaEn` y `venceEn` (ISO 8601 con zona), `medio`, `referencia`, `huellasGuardadas` (`{ id, compromiso }`, como en la comunicación de un pasivo), `documentos` (`{ documentoId, huella }` de cada documento enviado) y `cumplimiento` (`cumplido` o `cumplido_tarde`). No lleva el texto y, desde la versión 2, tampoco su huella ni la del conjunto (T1-498).

Reservados: ninguno.
