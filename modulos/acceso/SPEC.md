# Módulo de acceso abierto y operadores

Paquete `@crm/acceso`, esquema `acceso`. Registra los operadores inscriptos en el RNOF con su marca de vinculación, sus solicitudes de acceso a la red y los convenios de circulación que las instrumentan, con el reloj de 60 días para firmarlos; el procedimiento de solicitud y el convenio modelo versionados ante la AR, con el silencio de 15 días hábiles, los convenios a ajustar y la lista de pendientes de la transición (T1-80). También fiscaliza a los operadores y a su material rodante (T2-119). Después suma la capacidad, las ventanas y las verificaciones previas a la marcha con la inmovilización (T2-17; REQ-ACC-022). Requisitos: [plan/requisitos/ACC.md](../../plan/requisitos/ACC.md). Fuentes: contrato 1.1.1.115, 5.2.2, 5.2.4, 7.2.1.1, 7.2.3.4 y 7.2.5.1; técnico 2.1.1.8 y 5.1 a 5.4; circular 4, modificación 1.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests, cada una con su artículo: catálogos (`catalogos.ts`), alta, marca e inscripción vigente de un operador (`operadores.ts`), separación de funciones (`separacion.ts`), reloj y contenido del convenio (`convenios.ts`), versiones, silencio de la AR, ajuste y atraso desde la TdP (`versiones.ts`), criterios de asignación (`criterios.ts`), lo que la auditoría lleva de ellos (`criteriosEnLaAuditoria.ts`, `compromisoDeHuellas.ts`), fiscalización de operadores (`fiscalizacion.ts`) y de material rodante (`materialRodante.ts`), los topes de cargas (`limiteDeCargas.ts`), conservación (`conservacion.ts`) y los textos que la auditoría no copia (`textosEnLaAuditoria.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica el evento (`operadores.ts`, `solicitudes.ts`, `convenios.ts`, `versiones.ts`, `criterios.ts`, `aptitud.ts`, `evidencias.ts`, `materialRodante.ts`); `textosDeLaAuditoria.ts` audita sin los textos reservados (los criterios se auditan en `criterios.ts`) |
| `src/http/` | `crearPluginDeAcceso(dependencias)`: el plugin de Fastify que monta `apps/api`, con sus esquemas (`esquemas.ts`); las rutas de la fiscalización, en `fiscalizacion.ts` y `esquemasDeFiscalizacion.ts` |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/worker.ts` | `suscriptores` y `tareas` que registra `apps/worker` (vacías), y `crearSuscriptoresDeAcceso` y `crearTareasDeAcceso`, que necesitan la concesión |
| `src/contratos.ts` | Lo único que puede importar otro módulo: eventos y tipos públicos |

## Montaje

`crearPluginDeAcceso({ db, concesion, almacen?, tamanoMaximoDeArchivo?, limitesDeCargas?, reloj? })` recibe de la app:

- `db`: el Kysely de la base única.
- `concesion`: `{ empresa, tomaDePosesion, finDeConcesion }`. `empresa` es la de la concesionaria en la identidad (el claim `empresa` de sus usuarios); la TdP es un instante (`Date`); el fin de la concesión, una fecha `AAAA-MM-DD`. Salen de la configuración de la app.
- `almacen`: el de `@crm/archivos`, para las evidencias. Sin él, presentar una o pedir su archivo responde 503 `almacen-no-configurado`. Lo conecta T2-120 (`apps/api`).
- `tamanoMaximoDeArchivo`: los bytes que acepta el almacén. Con él se rechaza un archivo antes de anotarlo, y las dos rutas que reciben evidencias admiten un cuerpo de ese tamaño en base64; sin él rige el tope de Fastify (1 MiB).
- `limitesDeCargas`: cuántas evidencias se pueden cargar; por omisión, `LIMITES_DE_CARGAS` («Archivos de las evidencias»).
- `reloj`: opcional, el `Reloj` de `@crm/nucleo` (los tests fijan la hora).

`apps/worker` arma con `{ concesion }` la tarea `acceso.fiscalizacion-de-operadores` (`crearTareasDeAcceso`; cada hora, a los 5 minutos) y el suscriptor `acceso.compatibilidad-desde-stc` (`crearSuscriptoresDeAcceso`). Los registra T2-121 (`apps/worker`), el suscriptor antes de que STC publique (T2-66). Mientras tanto, nadie recibe el aviso de los 30 días ni el evento de un vencimiento; la lectura de la aptitud igual lo calcula.

## Reglas

- **Operador** (REQ-ACC-001; contrato 1.1.1.115 y 7.2.1.1): empresa del operador (`operadorEmpresaId`, la del claim `empresa` de sus usuarios), razón social, línea de la red e inscripción en el RNOF con número, fecha (`inscriptoEl`), constancia y vencimiento opcional (`venceEl`). Uno por empresa y línea (409 si se repite).
- **Marca de vinculación** (contrato 7.2.3.4): «vinculado» con su causa (`concesionario`, `controlada`, `controlante`, `mismo_grupo`, `ex_integrante_del_oferente`) o «no vinculado» sin causa, siempre con fecha de vigencia y fundamento. Cada cambio queda en el historial del operador (`acceso.vinculaciones`, que no se modifica) y en la auditoría con su vigencia y su fundamento; una marca nueva no rige antes que la vigente.
- **Inscripción vigente**: rige desde `inscriptoEl` hasta `venceEl` inclusive. Una solicitud de una empresa sin operador dado de alta, con el alta sin confirmar o sin inscripción vigente a la fecha **se recibe**, pero aprobarla es un 422 `operador-sin-inscripcion-vigente`; su rechazo lleva el motivo `sin-inscripcion-vigente` y el fundamento cita la falta.
- **Solicitud** (técnico 5.4.1): la presenta un usuario con rol `operador` (o `concesionario`, si la concesionaria se inscribió como operador). La empresa del operador sale del usuario autenticado, nunca del cuerpo; la línea tiene que estar en su alcance (404 si no) y en la red. Se aprueba o se rechaza una sola vez (409 después); la base no deja que una solicitud resuelta cambie.
- **Reloj de 60 días** (técnico 5.4.2.1): aprobar abre un reloj de 60 días corridos (`@crm/plazos`, vence al final del día 60 en hora argentina). Lo cumple el registro del convenio, con la fecha de la firma de la segunda parte: firmado hasta el día 60, a tiempo; después, cumplido tarde. La solicitud lo muestra en `plazoDelConvenio` (`en_curso`, `por_vencer`, `vencido` o `cumplido`, y `aTiempo`).
- **Convenio** (contrato 7.2.5.1; técnico 2.1.1.8 y 5.4.2.3): de una solicitud aprobada, uno solo, firmado por las dos partes con su fecha (no antes de la aprobación ni después de hoy), con las cláusulas de acceso, seguridad y mantenimiento, peaje y resolución de conflictos, y una versión existente del convenio modelo que regía a la fecha de la firma (`modeloVersionId`: aprobada o utilizable por silencio ese día; no un borrador, una presentada en curso, una observada o rechazada en plazo ni una ya reemplazada; la respuesta trae además `modeloVersion`, `v1`, `v2`…). Las faltas salen juntas en un 422 `convenio-invalido`. Firmado en la transición (antes de la TdP), rige desde la TdP (contrato 5.2.2 inc. 4 y 5.2.4); si no, desde su firma. La base no deja modificarlo.
- **Procedimiento de solicitud y convenio modelo** (REQ-ACC-002 y REQ-ACC-003; contrato 5.2.1 inc. 5, 7.2.3.1 y 7.2.3.2; técnico 2.1.1.8 y 5.4.2.3): dos documentos únicos de la concesión (no por operador ni por línea), con versiones numeradas por documento: `borrador` → `presentada` (fecha y constancia de la presentación ante la AR, no posterior a hoy) → `aprobada` (fecha y acto de aprobación, no antes de la presentación ni después de hoy) → `reemplazada`; o, desde `presentada`, `observada` o `rechazada` (respuesta de la AR con su fecha, no antes de la presentación ni después de hoy, y su constancia), que son finales: no rigen ni se aprueban, y el cambio es una versión nueva. Hay a lo sumo una aprobada y una presentada por documento: aprobar una versión reemplaza a la aprobada anterior y presentar una reemplaza a la presentada pendiente. Un cambio es una versión nueva que no rige hasta su aprobación; el contenido de una versión (título, referencia del texto y resumen de cambios) no cambia. Son textos con efecto legal: el sistema registra su trámite y el texto lo aprueba una persona.
- **Silencio de la AR** (técnico 5.4.2.3): presentar una versión del modelo abre un reloj de 15 días hábiles (calendario administrativo de `@crm/plazos`: sin fines de semana ni feriados nacionales), contados desde el día siguiente; su último día se guarda al presentar (`silencio_vence_el`). Una aprobación, una observación o un rechazo de la AR hasta el último día cortan el silencio (`aprobada_en_plazo`, `observada_en_plazo`, `rechazada_en_plazo`), y también un reemplazo, que cuenta desde la presentación de la versión nueva ante la AR (`reemplazo.reemplazadaEl`), no desde el día en que se cargó (`reemplazo.reemplazadaEn`). Vencido sin nada de eso, la versión queda «utilizable por silencio» desde el día siguiente (`silencio.estado = utilizable_por_silencio`, `silencio.utilizableDesde`), y lo sigue siendo como hecho aunque después se apruebe, se observe, se rechace o se reemplace. Una versión rige (`vigente`) si está aprobada o, del modelo, si está presentada con el silencio vencido: una respuesta tardía de la AR la deja de hacer regir desde que se registra («Interpretación: validar con el asesor»: el pliego no dice qué efecto tiene). Una fecha de presentación mal cargada no se edita: se presenta una versión nueva con `correccion` (el motivo), que reemplaza a la presentada pendiente desde la propia presentación de esta, así que nunca fue utilizable por silencio; sin presentada pendiente, 409. La correctora solo corrige la fecha: tiene el mismo título, referencia y cambios que la pendiente (si no, 422 en `correccion`). Si la pendiente ya tiene convenios firmados (se firmaron mientras era utilizable por silencio), la corrección borraría ese silencio hacia atrás: 409, leyendo los convenios en la misma transacción con la pendiente bloqueada.
- **Solicitud y procedimiento**: cada solicitud guarda la versión aprobada vigente del procedimiento al recibirla (`procedimientoVersion`, o `null` si no había ninguna aprobada).
- **Convenios a ajustar** (técnico 5.4.2.3): un convenio firmado con una versión del modelo que nunca se aprobó queda «a ajustar» cuando hay otra aprobada, salvo que su versión haya sido utilizable por silencio a la firma y la aprobada se haya aprobado antes de la firma: se firmó con el modelo que regía y solo se ajusta al que se apruebe después. Cuentan las fechas, no el número de versión (T1-111); trae `ajuste` (`firmadoCon` y `aprobado`, con id y número) y sale en `GET /acceso/convenios?aAjustar=true` hasta registrar la adenda (`POST /acceso/convenios/:id/adendas`), que lleva la versión aprobada vigente, su fecha (no antes del convenio ni de la aprobación del modelo, ni después de hoy) y su referencia. Un convenio que no está a ajustar no admite la adenda (409).
- **Pendientes de la transición** (anexo IV 5.5): `GET /acceso/pendientes-de-transicion` lista el procedimiento y el modelo hasta registrar la presentación de alguna versión; desde la TdP sin presentación, cada uno trae `atraso` con los días (cada día empezado, el de la TdP incluido) y la exposición de 1.000 UP por día («Interpretación: validar con el asesor»: el anexo no dice si cuenta la presentación o la aprobación; se toma la presentación, porque la aprobación no condiciona la TdP, contrato 5.2.3).
- **Criterios de asignación de ventanas** (REQ-ACC-009; contrato 7.2.3.3; técnico 5.4.1.4): versiones numeradas de toda la concesión, sin operador ni línea. Cada una lleva los cinco factores del contrato (`seguridadOperacional`, `eficiencia`, `continuidad`, `minimoConflicto`, `usoEfectivoHistorico`), cada uno con su `peso` (entero desde 1; los cinco suman 100) y su `medicion` (cómo se mide), y un resumen de `cambios` opcional. Que los cinco pesen y que sumen 100 es «Interpretación: validar con el asesor»: el pliego nombra los factores y no fija pesos. Las faltas salen juntas en un 422 `criterios-invalidos`. El contenido no cambia nunca: un cambio es otra versión. La asignación que los usa es T2-14.
- **Publicación de los criterios** (REQ-ACC-018; contrato 7.2.3.3 y 7.2.10.1): `borrador` → `vigente`, y `reemplazada` cuando se publica otra. La fecha y la hora las pone el sistema (`publicadaEn`), con precisión de milisegundos, y no se programan ni se retrasan: desde que se confirma, la ve cualquier usuario autenticado, también la reemplazada. Deja una constancia por cada operador registrado y línea, todas con ese mismo instante (el alta sin confirmar de la concesionaria no cuenta); un operador que se registra después la lee igual, sin constancia. La publicación espera a las altas y a las confirmaciones en curso, y las que llegan después la esperan a ella: todo operador registrado antes de `publicadaEn` tiene su constancia (`bloquearAltasDeOperadores`). Quien puede publicar ve todas las constancias, aunque su alcance no nombre a los operadores, y todas van en la auditoría de la publicación. No pide convenio ni pago. Las demás publicaciones y los rubros que faltan son T2-93 y T2-97. Publicar una ya publicada, o una con un número anterior al de la última publicada, es un 409.
- **Textos que la base no admite** (T1-513 y T1-521): el carácter nulo (U+0000) o un surrogate UTF-16 sin pareja, en la dirección, la consulta o el cuerpo de cualquier ruta, responde 422 `texto-no-admitido` con cada campo en `errores`, sin repetir lo recibido y sin guardar nada. Va después del permiso y antes de validar la forma. El módulo no tiene un control propio: es el de la API para todas las rutas (`apps/api/src/controlDeTextos.ts`), con la regla de `@crm/nucleo`. Montado sin la API, el plugin no lo tiene; el entorno de los tests del módulo (`src/entorno.test-utils.ts`) monta la misma regla.

## Fiscalización de los operadores

REQ-ACC-020; contrato 7.2.6.1 a 7.2.6.3; técnico 5.6.1 a 5.6.4; anexo IV 5.2.

- **Seis condiciones** (técnico 5.6.3): `inscripcion-rnof`, `reglamento-operativo`, `seguro-de-responsabilidad-civil`, `material-rodante`, `personal-habilitado` y `control-de-trafico-compatible`. A ellas se suman las **acreditaciones** que configure el concesionario para todos (técnico 5.6.4), exigibles desde mañana o después; se retiran con un motivo y su código no se reutiliza.
- **Evidencia**: un archivo con el último día que vale (obligatorio para el operador) y el cargo que la sigue. Nace `presentada` y el concesionario la acepta o la rechaza con su motivo; una `aceptada` se puede revocar. Nada más cambia: una corrección es otra evidencia.
- **Apto**: con todo lo exigido aceptado y vigente, hasta el último día inclusive. Vale la evidencia que vence más tarde. Las causas son `sin-evidencia`, `vencida`, `revocada` y, si falta confirmar el alta de la concesionaria, `sin-confirmar`. Nadie escribe la aptitud a mano: pasar a «no apto» es revocar la evidencia de la condición que no se cumple.
- **Volver a «apto»** exige una evidencia presentada después de la revocación; aceptar una que ya estaba responde 409.
- **La aptitud mira la fecha**: `GET …/aptitud` la calcula en el momento con la fecha de hoy, también si la tarea no corrió. Vencida hoy es no apto hoy. Un operador que nunca publicó nada no es apto.
- **Desde cuándo y cuándo se supo**: la multa es por circular incumpliendo (anexo IV 5.2), así que cada registro de `acceso.aptitudes` y cada evento llevan las dos fechas. `desde` es el instante en que dejó de ser apto: el inicio del día siguiente al último que vale, el día en que se empezó a exigir una acreditación o el momento de la revocación; el que nunca fue apto no lo es desde su registro. `detectadaEn` es cuándo lo supo el sistema. `desde` no cambia si solo cambian las faltas, y nunca es anterior al del registro previo.
- **Cuándo se publica**: al aceptar, rechazar o revocar, al confirmar un alta, al retirar una acreditación y en la tarea de cada hora, si cambió si es apto o por qué no lo es. **Antes de aplicar cualquiera de esos cambios, y antes de guardar una verificación de STC, se registra y publica lo que ya había vencido**: si no, al renovar antes de que corra la tarea se perdería el período sin aptitud. Exigir una acreditación no lo necesita, porque rige desde mañana.
- **Orden**: lo vencido se recorre día por día. Dos vencimientos de días distintos detectados juntos dan dos registros, en orden, los mismos que si la tarea hubiera corrido cada día. `numero` crece de a uno por operador; la fila del operador bloqueada impide que dos corridas repitan un registro.
- **Aviso** 30 días antes («Interpretación: validar con el asesor»: el pliego no fija anticipación), una vez por evidencia. La tarea abre una transacción por operador; si uno falla sigue con los demás, y al final falla la corrida.
- **Límites**: la suficiencia del seguro la juzga quien acepta la evidencia, porque el pliego no fija el monto. El vencimiento cargado en el alta de la inscripción en el RNOF no se cruza con el de su evidencia.

## Material rodante

REQ-ACC-021; técnico 5.4.3.1, 5.6.3 inc. 4 y 6, y 27.8.2.

- **Unidad**: identificación, única en el operador; tipo (`locomotora`, `vagon`, `coche`, `otro`) y tara en kg, que se corrigen con rastro. Se acredita con evidencias, como el operador: `habilitacion` (con vencimiento), `certificacion-tecnica` y `equipo-compatible` (el vencimiento es opcional).
- **Rueda**: vale la medición de fecha más reciente, contra el mínimo que rige para su tipo. El pliego no trae el número: el concesionario lo fija con su fundamento, y sin mínimo configurado la unidad no se puede declarar apta (`sin-minimo-configurado`).
- **Equipo compatible**: manda lo último que informó STC, y ante la duda entre dos verificaciones vale la incompatible («Eventos que consume»); mientras no informe nada, la evidencia que aceptó el concesionario. Si el concesionario **revoca** la evidencia `equipo-compatible` después de la última verificación de STC, falta (`revocada`) hasta que STC verifique de nuevo: ni otra evidencia ni una verificación anterior que llega tarde la levantan. Se le exige a toda unidad, también a la remolcada: «Interpretación: validar con el asesor».
- **Formación**: `GET /acceso/operadores/:id/formacion?unidades=A,B` dice si se puede declarar apta y qué le falta a cada unidad. No lo es si una tiene una falta, no está registrada o es de otro operador. No mira si el operador es apto: son dos preguntas.
- **Falta**: el rechazo de una unidad por comunicación fehaciente (T2-56) y las verificaciones previas a la marcha, su constancia y la inmovilización (T2-17; REQ-ACC-022), que no están en este módulo todavía.

## Archivos de las evidencias

El almacén no deja borrar (ADR 0002). Por eso el tipo y el tamaño se controlan antes; después la clave se anota y se confirma en `acceso.cargas_de_evidencias`, se sube el archivo y recién entonces una transacción guarda la evidencia, la audita y la publica. Si la auditoría está ocupada (503) o algo falla, queda la clave anotada sin evidencia; el mismo pedido de la misma persona la retoma, con la huella comprobada, y no sube otra copia.

**El mismo pedido dos veces.** Un candado por persona, dueño, condición y huella pone uno detrás del otro. Si ese archivo ya se presentó para esa condición y espera resolución, responde 409 con el id de la evidencia; a la vez, uno responde 201 y los demás 409. Queda un solo archivo. Una rechazada o revocada sí se puede volver a presentar.

**Topes de cargas** (`LIMITES_DE_CARGAS`; números de operación, el pliego no los fija). Se cuentan antes de anotar y de subir, y al pasarlos responde 429 con `Retry-After`:

| Tope | Cuánto | Por qué |
| --- | --- | --- |
| Por persona (`demasiadas-cargas-de-evidencias`) | 100 por hora | Las tres evidencias de una formación de 30 unidades, de una sentada |
| Por operador, con todas sus personas, líneas y unidades, y lo que carga el concesionario sobre él (`tope-de-cargas-del-operador`) | 1000 cada 30 días | Unas 300 unidades por mes. Lleva ventana y no un total de por vida: un operador circula durante años y un total lo frenaría del todo |
| Cupo de renovación, con otro tope alcanzado | 3 por día y por condición | El tope no puede impedir volver a ser apto: la evidencia que reemplaza una vencida, revocada o por vencer entra igual, y también la primera de una acreditación que sumó el concesionario. No entra la primera de las seis condiciones del técnico 5.6.3, que se conocen desde el alta, ni la primera de una unidad |

Retomar una carga a medias no gasta el tope.

Una evidencia puede ser la licencia de una persona (Ley 25.326). El módulo no pide ni guarda nombres, documentos ni números de licencia: una sola evidencia acredita la condición `personal-habilitado`, con el vencimiento más próximo. El sistema no sabe qué trae un archivo, así que las reglas valen para todas las evidencias:

| Quién | Cómo lo baja |
| --- | --- |
| Operador | `GET …/archivo`, solo lo que cargó su empresa; lo de otra, también lo que cargó el concesionario sobre él, 404 |
| Concesionario | `POST …/archivo/lecturas`, con los roles **`concesionario` y `datos_reservados`** y un motivo (422 sin él). El motivo se guarda reservado y la auditoría lleva su id, como en bienes y sucesos |
| CNRT | 403, como en bienes y sucesos: no puede tener el rol `datos_reservados` (Ley 25.326) |

**Quien acepta una evidencia tiene que poder verla**: el puesto que las verifica (técnico 5.6.3) necesita los dos roles. Aceptar exige solo `concesionario`; el sistema no comprueba que quien acepta haya abierto el archivo. La URL dura 5 minutos. Cada pedido que llega a una evidencia, también el rechazado, se audita antes de responder; si no se pudo auditar no se muestra y queda en el log quién y qué evidencia, solo con los ids. Sin el rol, la ruta del concesionario responde 403 antes de buscarla.

## Separación de funciones

El operador solo crea y lee sus solicitudes. El alta de un operador, la confirmación de un alta, el cambio de la marca, aprobar o rechazar una solicitud y registrar un convenio exigen, en el caso de uso, el rol `concesionario` y que la empresa del usuario no sea la del operador (403 `prohibido` o `conflicto-de-interes`). `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe.

Si el operador es la propia concesionaria (`operadorEmpresaId` igual a `concesion.empresa`; contrato 7.2.3.4 y circular 4, modificación 1), la empresa es la misma por definición y la condición pasa a ser de dos personas:

- su alta entra pendiente (`altaConfirmada: false`) y la confirma otro usuario concesionario (`POST /acceso/operadores/:id/confirmacion`); hasta entonces sus solicitudes no se aprueban;
- su marca es «vinculado» por la causa `concesionario` y no cambia (422 `marca-fija`);
- aprobar, rechazar y registrar el convenio de una solicitud los hace un usuario concesionario distinto de quien la cargó (403 `misma-persona`).

Es una regla de conflicto de interés en el acceso abierto: la valida una persona en la PR de T1-59.

Las versiones del procedimiento y del modelo las crea, presenta, aprueba y responde un usuario con rol `concesionario` de la empresa de la concesionaria (un operador o un subcontratista reciben 403, y un usuario concesionario de otra empresa con la concesionaria en su alcance, también). La versión vigente la lee cualquier usuario autenticado; un borrador, una presentada sin silencio vencido o una reemplazada, solo un concesionario con la concesionaria en su alcance, sin restricción de línea ni ramal (si no, 404). Los criterios de asignación los carga y los publica un usuario con rol `concesionario`, sin rol `operador`, `subcontratista` ni `cnrt`, de la empresa concesionaria y con ella en su alcance, sin restricción de línea ni ramal; el mismo es el único que lee los borradores (`puedeGestionarCriterios`). A diferencia de las versiones del procedimiento y del modelo, no alcanza con el rol y el alcance: se mira la empresa del usuario. Al crear, los demás reciben 403; al publicar un borrador, 403 un operador o un subcontratista y 404 un concesionario de otra empresa. La regla de los vinculados designados (REQ-ACC-019) es T2-92.

La adenda de ajuste sigue la misma separación de funciones que el convenio. La lista de pendientes de la transición es del concesionario (403 para los demás roles).

En la fiscalización (T2-119), el operador solo adjunta evidencias, de su empresa y en su línea. Aceptar, rechazar o revocar, exigir o retirar una acreditación, registrar o corregir una unidad, medir su rueda y fijar un mínimo exigen el rol `concesionario`, sin los de operador, subcontratista ni CNRT, de la empresa concesionaria (`exigirFiscalizador`): el operador recibe 403 también sobre lo suyo, el subcontratista siempre, y otro operador, 404. Si el operador es la propia concesionaria, no resuelve quien presentó la evidencia. `empresa_id` es la de quien escribe y `operador_empresa_id`, la del operador registrado; ninguna sale del cuerpo.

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
| `GET /acceso/convenios` | leer `acceso.convenio` | Listado por alcance, `linea` y `aAjustar`, paginado por id |
| `POST /acceso/convenios` | escribir `acceso.convenio` | Registra el convenio firmado de una solicitud aprobada |
| `GET /acceso/convenios/:id` | leer `acceso.convenio` | Detalle con su plazo, su ajuste y sus adendas; 404 si es de otro operador |
| `POST /acceso/convenios/:id/adendas` | escribir `acceso.convenio` | Adenda que ajusta el convenio al modelo aprobado |
| `GET /acceso/procedimiento/versiones` | leer `acceso.procedimiento` | Versiones por `estado`, paginadas por id (los demás roles, solo la vigente) |
| `POST /acceso/procedimiento/versiones` | escribir `acceso.procedimiento` | Versión nueva en borrador |
| `GET /acceso/procedimiento/versiones/:id` | leer `acceso.procedimiento` | Una versión; 404 si no es vigente y el usuario no es el concesionario |
| `POST /acceso/procedimiento/versiones/:id/presentacion` | escribir `acceso.procedimiento` | Presentación ante la AR con fecha y constancia |
| `POST /acceso/procedimiento/versiones/:id/aprobacion` | escribir `acceso.procedimiento` | Aprobación con fecha y acto |
| `POST /acceso/procedimiento/versiones/:id/respuesta` | escribir `acceso.procedimiento` | Respuesta de la AR que observa o rechaza la presentada, con fecha y constancia |
| `… /acceso/convenio-modelo/versiones …` | `acceso.convenio-modelo` | Las mismas seis rutas para el convenio modelo; la presentación abre el silencio de 15 DH |
| `GET /acceso/criterios-de-asignacion` | leer `acceso.criterios-de-asignacion` | Versiones por `estado`, paginadas por id; los borradores, solo quien los gestiona |
| `POST /acceso/criterios-de-asignacion` | escribir `acceso.criterios-de-asignacion` | Versión nueva en borrador |
| `GET /acceso/criterios-de-asignacion/:id` | leer `acceso.criterios-de-asignacion` | Una versión con sus constancias (el operador, la suya; quien puede publicar, todas); 404 si es un borrador ajeno |
| `POST /acceso/criterios-de-asignacion/:id/publicacion` | escribir `acceso.criterios-de-asignacion` | Publica para todos los operadores en un instante |
| `GET /acceso/operadores/:id/aptitud` | leer `acceso.operador` | Si es apto, con cada condición, su evidencia, su vencimiento y su responsable |
| `GET /acceso/operadores/:id/formacion` | leer `acceso.operador` | Si las `unidades` (separadas por comas, hasta 200) pueden formar un tren apto |
| `POST /acceso/operadores/:id/evidencias`, `POST /acceso/material-rodante/:id/evidencias` | escribir `acceso.evidencia` | Presenta una evidencia, con el archivo en base64 |
| `GET /acceso/evidencias`, `GET /acceso/evidencias/:id` | leer `acceso.evidencia` | Listado por alcance, `operadorId`, `unidadId` y `estado`, y detalle |
| `GET /acceso/evidencias/:id/archivo` | leer `acceso.evidencia` | URL temporal del archivo, auditada, para el operador que lo cargó |
| `POST /acceso/evidencias/:id/archivo/lecturas` | rol `datos_reservados`, leer `acceso.evidencia` | La misma, para el concesionario, con su `motivo` |
| `POST /acceso/evidencias/:id/resolucion`, `POST /acceso/evidencias/:id/revocacion` | escribir `acceso.evidencia` | La acepta o la rechaza; deja sin efecto una aceptada |
| `GET` y `POST /acceso/acreditaciones`, `POST /acceso/acreditaciones/:id/retiro` | `acceso.acreditacion` | Lo que se exige además de las seis condiciones; lo lee todo usuario |
| `GET` y `POST /acceso/material-rodante`, `GET /acceso/material-rodante/:id` | `acceso.unidad` | Unidades por alcance, `operadorId` y `tipo`, con lo que le falta a cada una; registro |
| `POST /acceso/material-rodante/:id/correccion`, `POST /acceso/material-rodante/:id/mediciones` | escribir `acceso.unidad` | Corrige tipo y tara; registra una medición de rueda |
| `GET` y `POST /acceso/diametros-minimos` | `acceso.diametro-minimo` | Mínimos de rueda por tipo; los lee todo usuario |
| `GET /acceso/pendientes-de-transicion` | leer `acceso.transicion` | Procedimiento y modelo sin presentar, con el atraso desde la TdP |

Los listados filtran en SQL por el alcance del usuario sobre `operador_empresa_id` y `linea` (contrato 7.2.10.2): el operador ve lo suyo. El acceso abierto no se asigna por ramal, así que un usuario restringido a ramales no ve estos registros. Las rutas por id cargan el registro y llaman `exigir(usuario, accion, { tipo, id, empresa: operadorEmpresaId, linea })` antes de leer o escribir.

## Auditoría de los borradores de los criterios

REQ-ACC-019; contrato 7.2.10.2. Cada borrador que se muestra, por id o en el listado, y cada lectura rechazada queda en la auditoría con la acción `consulta` (`auditarConsulta`), en una transacción confirmada **antes** de responder: si la auditoría falla, la respuesta es un 500 sin el contenido (un 503 con su espera si está ocupada, T1-640), y un 404 no la revierte. El recurso es `acceso.criterios-de-asignacion/<id>`, o sin id si quien no puede leerlos pide `estado=borrador` en el listado. El registro lleva `empresa`, `linea` (`null`), `tipoDeDato` (`criterios-de-asignacion`), `periodo` (`null`), `version` (el número), `estabaPublicado` (`false`) y `resultado` (`permitida` o `rechazada`). Es la forma que pide T2-07 hoy: el ADR 0025 (T2-94), en Propuesta, puede cambiarla antes de producción. Un intento de publicar un borrador sin poder hacerlo lleva los mismos campos con la acción `publicar-rechazado`. No se audita leer lo publicado, ni un id que no existe. Lo que rechaza el permiso de la ruta (la CNRT al escribir, o un usuario sin rol que lea) no llega al módulo y no queda auditado acá.

**Si la auditoría no lo pudo anotar** (T1-669, REQ-PLA-003; Ley 25.326, art. 9), el pedido falla igual y el log lleva una línea de error con `usuario` (el id) y `versiones` (los ids; vacía en el listado de quien no puede leer borradores), sin nombres, textos ni motivos: `auditarConRastro`, en `src/aplicacion/criterios.ts`. El mensaje dice si fue un intento rechazado de publicar, uno de leer o una lectura permitida que no se mostró. El motivo de la falla lo escribe el manejador común de la API, en el mismo pedido.

Quién cargó y quién publicó una versión (`registradoPor`, `publicadaPor`) sale solo para quien gestiona los criterios; a los demás, `null`.

## Textos que la auditoría no copia

T1-502; REQ-PLA-003 y REQ-PLA-011; Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; `plan/decisiones.md`, 2026-12-25. La cadena de auditoría no se corrige ni se borra y sale entera en la exportación completa del final de la concesión, también sin los reservados. Por eso un texto que nombra a una persona, o que puede nombrarla, no se copia ahí:

- Va a `acceso.textos_de_la_auditoria` (migración 0005), en la misma transacción que el cambio. En la auditoría el campo dice «[reservado]» y `textosGuardados`, dentro de `antes` y de `despues`, lleva su lugar y el id de la fila: `[{ "campo": "adendas[0].referencia", "id": "tau_…" }]`, nunca el valor ni su huella. La fila guarda el campo sin el número de la lista (`adendas[].referencia`), y si el recurso ya tiene ese campo con el mismo texto se usa su id en lugar de guardar otra.
- Un registro cargado antes de la 0005 guarda lo que decía la primera vez que se audita entero. El cambio de marca de un operador no guarda nada: su auditoría lleva solo la marca y la versión, sin esos textos. Lo que ya estaba en la auditoría no se toca.
- El caso de uso es `auditarSinTextos` (`src/aplicacion/textosDeLaAuditoria.ts`) y los campos de cada registro están en `RESERVADOS_EN_LA_AUDITORIA` (`src/dominio/textosEnLaAuditoria.ts`).

| Registro | A la tabla | En claro, con la ayuda que pide no escribir datos de personas |
| --- | --- | --- |
| Operador | `razonSocial`, `inscripcion.numero`, `inscripcion.constancia` | `vinculacion.fundamento`, también en su historial; `operadorEmpresaId`, que es un código |
| Solicitud | `descripcion` | `rechazo.fundamento` |
| Convenio | las cuatro `clausulas`, `adendas[].referencia` | |
| Versión del procedimiento o del modelo | `titulo`, `referencia`, `presentacion.constancia`, `aprobacion.acto`, `respuesta.constancia` | `cambios`, `reemplazo.correccion` |
| Evidencia | `responsable`, `resolucion.motivo`, `revocacion.motivo` | |
| Lectura del archivo de una evidencia | `motivo` | |
| Acreditación, unidad, medición y mínimo | | `descripcion`, `retiro.motivo`, `identificacion`, `fundamento` |

- **El archivo de una evidencia** no lleva su huella a la auditoría: lleva `compromisoDelArchivo`, con una sal de la fila, en el formato de «Compromisos de los criterios».
- **Los criterios de asignación** no usan esta tabla: su auditoría lleva compromisos con sal («Compromisos de los criterios», abajo).
- **Quién firma**: el módulo no guarda el nombre ni el cargo de quien firma un convenio, una adenda o un acto de la AR, solo las fechas y la referencia. Si alguien los escribe en la referencia, están en la tabla.
- **Los eventos** tampoco llevan los textos de la tabla. Los fundamentos, `motivo` y `correccion` van en claro.
- **La exportación completa sin los reservados** saca esas mismas columnas (comentario `reservado`): de un operador quedan el código de su empresa, la línea, las fechas de su inscripción y su marca; de una solicitud, su estado, sus fechas y el fundamento del rechazo; de un convenio, las partes por su código, las fechas y la versión del modelo; de una adenda, su fecha y la versión; de una versión, su documento, su número, su estado, sus fechas, el resumen de cambios y el motivo de una corrección; de una versión de los criterios, su número, su empresa, quién la cargó y la publicó, y sus fechas. Con los reservados sale todo.
- **Límites**: un nombre escrito en un campo que queda en claro no se detecta. La tabla no está encadenada: su fila no se puede cambiar ni borrar, pero la cadena no lo detectaría si alguien con la dueña de la base lo hiciera. Lo auditado y los eventos publicados antes de la 0005 quedan como estaban.

Para reconstruir un cambio, con el rol que lee la base:

```sql
select r.secuencia, lado.nombre as lado, g ->> 'campo' as campo, t.texto
from auditoria.registro r
cross join lateral (values ('antes', r.antes), ('despues', r.despues)) lado(nombre, datos)
cross join lateral jsonb_array_elements(lado.datos -> 'textosGuardados') g
join acceso.textos_de_la_auditoria t on t.id = g ->> 'id'
where r.recurso = 'acceso.operador/<id>'
order by r.secuencia, lado, campo;
```

## Compromisos de los criterios

T2-07; REQ-ACC-019; contrato 7.2.10.2; Ley 25.326, art. 4. La auditoría sale entera en toda exportación, también sin los reservados, y nadie recibe los criterios antes de su publicación. Por eso, de un borrador la auditoría lleva un compromiso con sal en vez del contenido (`src/dominio/criteriosEnLaAuditoria.ts`):

| Registro | Qué lleva |
| --- | --- |
| Alta (`crear`), y el `antes` de la publicación | `id`, `empresaId`, `numero`, `estado`, `registradoPor`, `registradoEn`, `conservarHasta` y `compromisos` (`contenido` y `mediciones`). Ni pesos, ni mediciones, ni el resumen de `cambios`, ni las sales |
| Publicación (`publicar`), el `despues` | La versión completa con los pesos, el resumen y las constancias; cada `medicion` como «[reservado]»; los mismos `compromisos`, y `salDelContenido` |

- **`contenido`** compromete los pesos y el resumen de cambios, que al publicar son públicos. Con lo que lleva el registro de la publicación, cualquiera que tenga la cadena vuelve a calcular el compromiso del alta y comprueba que se publicó lo que se había cargado. Con otro peso no coincide.
- **`mediciones`** compromete cómo se mide cada factor. Es texto libre que puede nombrar a una persona: ni las mediciones ni su sal van nunca a la auditoría, tampoco al publicar. Se comprueba con `factores` y `sal_de_las_mediciones` de `acceso.criterios`, que salen solo en la exportación con los reservados.
- **Dos sales**, al azar y distintas en cada versión: con una sola, publicar la de los pesos dejaría probar las mediciones. Un hash sin sal no sirve, porque un peso es un número de 1 a 100 y se adivina probando.
- **Formato**: el de `crm-compromiso-de-huellas-v1` (T1-501; `src/dominio/compromisoDeHuellas.ts`): el SHA-256 de un texto con un renglón para la versión, otro para la sal y uno por dato, `nombre=huella`, ordenados por nombre y cada uno terminado en `\n`. La huella es el SHA-256 del valor en UTF-8; un peso, en decimal (`20`). Los nombres de `contenido` son `<factor>.peso` y `cambios`, que falta si no hay resumen; los de `mediciones`, `<factor>.medicion`.
- **Exportación sin los reservados**: de un borrador salen su número, su empresa, sus fechas, quién la cargó y sus compromisos; ningún peso, medición, resumen ni sal, en ningún archivo. De una versión publicada salen los pesos, el resumen y la sal del contenido, solo en el registro de auditoría de su publicación; las mediciones y su sal, en ningún lado. Con los reservados sale todo.
- **Por fuera de la auditoría**: los eventos no llevan nada de esto, el registro de cada lectura de un borrador lleva solo el número de la versión, y el log lleva solo ids, y solo si la auditoría falló («Auditoría de los borradores de los criterios», arriba).
- **Límite**: si se pierden la fila y su sal, los compromisos de un borrador ya no se pueden comprobar. La base no deja cambiarla ni borrarla.

## Datos

- Toda tabla rechaza `DELETE` y `TRUNCATE` en la base (`acceso.rechazar_borrado()`, migración `0001-inalterabilidad.sql`) y lleva `conservar_hasta`: fin de la concesión más 10 años (contrato 24.3.3). Cada tabla nueva de registros lleva los dos triggers y esa columna.
- Cada tabla lleva `empresa_id` (empresa del usuario que registró), `operador_empresa_id` y `linea`, con índice (contrato 7.2.10.2). La base rechaza el cambio de cualquiera de los tres (`acceso.empresas_inmutables()`), el cambio de una solicitud resuelta (`acceso.solicitud_resuelta_inmutable()`) y cualquier `UPDATE` del historial de la marca o de un convenio (`acceso.rechazar_cambio()`). Las reglas de la marca (causa si y solo si vinculado; la concesionaria, vinculada por ser el concesionario) y las cláusulas del convenio también están como `check`.
- `acceso.versiones` (migración `0003-procedimiento-y-convenio-modelo.sql`) lleva `empresa_id` con índice, sin operador ni línea porque los documentos son de toda la concesión; la base rechaza cambiar su contenido o los datos ya puestos de su presentación, aprobación o reemplazo, y que el estado retroceda (`acceso.version_inmutable()`), y no admite dos aprobadas ni dos presentadas del mismo documento (índices únicos parciales). `solicitudes.procedimiento_version_id` y `convenios.modelo_version_id` apuntan a ella; un convenio nuevo sin versión del modelo no entra (`modelo_versionado`, `not valid` para los anteriores a la migración). La migración `0004-respuesta-de-la-ar-y-fecha-del-reemplazo.sql` suma la respuesta de la AR (`respondida_el`, `resultado_de_respuesta`, `constancia_de_respuesta`, `respondida_por`), la fecha efectiva del reemplazo (`reemplazada_el`, completada para los reemplazos anteriores con la presentación o la aprobación de la versión nueva) y el motivo de una corrección (`correccion`); `version_inmutable()` también rechaza cambiarlos una vez puestos. `acceso.adendas` repite la empresa del operador y la línea de su convenio con una clave foránea compuesta y no admite `UPDATE`.
- `acceso.textos_de_la_auditoria` (migración `0005-textos-de-la-auditoria.sql`, T1-502): `recurso`, `campo`, `texto` (reservado), `empresa_id` con índice y `conservar_hasta` del registro de donde sale, quién y cuándo. No lleva operador ni línea: se autoriza por su recurso, y ninguna ruta la muestra. La base rechaza `DELETE`, `TRUNCATE` y todo `UPDATE`. La misma migración marca `reservado` las columnas de origen.
- `acceso.criterios` (migración `0006-criterios-de-asignacion.sql`): `empresa_id` con índice, sin operador ni línea. La base exige los cinco factores con pesos que sumen 100, que la versión nazca en borrador, que de un borrador solo cambie su publicación, y que la hora y el número avancen con cada publicación; guarda las dos sales de cada versión (`sal_del_contenido` y `sal_de_las_mediciones`), que no se repiten ni cambian, y marca `reservado` las dos, `factores` y `cambios`; una versión publicada rechaza todo `UPDATE` (`acceso.criterios_inmutables()`). Que está reemplazada se calcula al leer. `acceso.constancias_de_criterios` lleva una fila por operador y línea, con índice por empresa y por alcance, no admite `UPDATE`, y su clave foránea `(criterios_id, publicada_en)` impide un instante distinto del de la publicación.
- `crm_app` tiene `select`, `insert` y `update` sobre operadores, solicitudes, versiones y criterios, y `select` e `insert` sobre vinculaciones, convenios, adendas, constancias de criterios y los textos de la auditoría.

- La fiscalización (migración `0007-fiscalizacion-de-operadores.sql`, T2-119) agrega nueve tablas: `acreditaciones`, `unidades`, `cargas_de_evidencias`, `evidencias`, `aptitudes`, `avisos_de_vencimiento`, `diametros_minimos`, `mediciones_de_rueda` y `compatibilidades_de_stc`. `crm_app` agrega y lee en todas y solo cambia acreditaciones (su retiro, una vez), unidades (tipo y tara, con la versión de a uno, `acceso.unidad_inmutable()`) y evidencias (su estado, en el orden permitido, `acceso.evidencia_inmutable()`). Son `reservado`: `responsable` y los dos motivos de `evidencias`, y `huella` y `sal` de `cargas_de_evidencias`. Las acreditaciones y los mínimos son de toda la concesión, sin operador ni línea; lo de STC no trae línea.

## Eventos que consume

### De STC: `stc.terminal.compatibilidad` (versión 1)

La compatibilidad de la terminal de cada locomotora (REQ-ACC-021), que publicará STC (T2-66). Se suscribe por su nombre y con esquema propio; campos de más se ignoran (ADR 0009 §3 y ADR 0012).

| Campo | Forma |
| --- | --- |
| `operador` | Código de la empresa del operador, el mismo `operadorEmpresaId` de acceso |
| `locomotora` | Su identificación, la del registro de acceso; sin distinguir mayúsculas |
| `identificador` | El de la terminal, texto |
| `version` | La de la terminal, texto |
| `compatible` | `true` o `false` |
| `ultimaVerificacion` | Instante ISO 8601 con zona horaria |

Es idempotente por el id del evento. **Qué verificación vale** lo decide un solo lugar, `consultaDeUnidades` (`src/aplicacion/materialRodante.ts`), y sus casos están en la tabla de `src/http/ordenDeStc.test.ts`:

- Cada una tiene dos instantes: su **orden**, que es la fecha de la verificación (o la de recepción, si es futura: más de 5 minutos después de recibirla), y **de cuándo es**, la anterior de las dos, que nunca queda en el futuro y se compara con la revocación de `equipo-compatible`.
- Un «compatible» vale solo si es posterior a **todos** los «incompatibles» de esa locomotora por los dos instantes. Con un empate, o si no coinciden, gana el «incompatible»: ante la duda, la unidad no es apta. Vale el último que cumple; si no hay ninguno, el último «incompatible». Uno que llega tarde no pisa al más reciente.
- Un «compatible» **futuro**, además, no cuenta hasta su fecha, deja de valer con la primera verificación que llega después de él, y le gana a un «incompatible» futuro solo si también declara una fecha posterior.
- Un «incompatible» futuro cuenta en el acto, y lo levanta una verificación posterior a cuando se recibió.

Puede llegar antes que el registro de la unidad. Uno que no se puede leer falla, nombra los campos que faltan sin su valor y queda para reintentar: ignorarlo dejaría como compatible un equipo que no lo es.

## Eventos que publica

Cada evento se publica con `publicar(trx, { tipo, version, datos })` de `@crm/eventos`, dentro de la transacción del caso de uso. Los tipos de TypeScript están en `src/contratos.ts` (`EVENTOS_DE_ACCESO`). Un suscriptor de otro módulo valida los datos con su propio esquema y tolera campos de más (ADR 0009 §3); un cambio incompatible sube la versión y convive con la anterior hasta que todos los suscriptores migran.

Ningún evento lleva los textos que pueden nombrar a una persona (T1-502, arriba); los fundamentos y los motivos piden en su campo no escribir datos de personas. Las fechas van en ISO 8601 con zona horaria, salvo las que terminan en `El`, `vigenteDesde` y `conservarHasta` (`AAAA-MM-DD`).

### Campos comunes

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `empresaId` | string | Empresa del usuario que registró el recurso |
| `operadorEmpresaId` | string | Empresa del operador (autorización por recurso, contrato 7.2.10.2) |
| `linea` | string | Línea |

### `acceso.operador-registrado` · versión 2

Lo publica el alta de un operador (REQ-ACC-001). La versión 2 (T1-502) quita la razón social y el número de inscripción, porque el operador puede ser una persona. Datos: los campos comunes más `operadorId`, `inscripcion` (`{ inscriptoEl, venceEl }`), `vinculacion` (`{ vinculado, causa, vigenteDesde, fundamento }`), `esLaConcesionaria` (boolean), `altaConfirmada` (boolean: `false` mientras el alta de la concesionaria espera al segundo usuario) y `conservarHasta`.

Reservados: ninguno.

### `acceso.alta-de-operador-confirmada` · versión 1

Lo publica la confirmación del alta de la concesionaria como operador. Datos: los campos comunes más `operadorId` y `confirmadaEn`.

Reservados: ninguno.

### `acceso.vinculacion-cambiada` · versión 1

Lo publica cada cambio de la marca de vinculación (REQ-ACC-001; contrato 7.2.3.4). Lo usan la neutralidad en la asignación de ventanas y los informes a la AR. Datos: los campos comunes más `operadorId`, `anterior` (`{ vinculado, causa, vigenteDesde }`), `vinculacion` (la marca nueva, con su fundamento) y `version` (la del operador después del cambio).

Reservados: ninguno.

### `acceso.solicitud-recibida` · versión 1

Lo publica cada solicitud de acceso. Datos: los campos comunes más `solicitudId`, `recibidaEn`, `procedimientoVersionId` (la versión aprobada del procedimiento con la que se tramita, o `null`; campo agregado por T1-80, compatible) y `conservarHasta`.

Reservados: ninguno.

### `acceso.solicitud-aprobada` · versión 1

Lo publica la aprobación de una solicitud (REQ-ACC-005). Lo usan los avisos del reloj del convenio. Datos: los campos comunes más `solicitudId`, `aprobadaEn` y `convenioVenceEl` (último día de los 60 corridos para firmar).

Reservados: ninguno.

### `acceso.solicitud-rechazada` · versión 1

Lo publica el rechazo de una solicitud. Datos: los campos comunes más `solicitudId`, `rechazadaEn`, `motivo` (`sin-inscripcion-vigente` \| `fundado`) y `fundamento`.

Reservados: ninguno.

### `acceso.convenio-registrado` · versión 1

Lo publica el registro de un convenio de circulación firmado (REQ-ACC-005). Lo usan el peaje y la programación del tráfico. Datos: los campos comunes más `convenioId`, `solicitudId`, `operadorId`, `firmadoEl`, `vigenteDesde`, `modeloVersion` (`v1`, `v2`…), `modeloVersionId` (agregado por T1-80, compatible), `firmadoATiempo` (boolean: dentro de los 60 días) y `conservarHasta`.

Reservados: ninguno.

### Eventos de las versiones del procedimiento y del convenio modelo

Las versiones son de toda la concesión: en lugar de los campos comunes llevan `versionId`, `empresaId` (la concesionaria), `documento` (`procedimiento` \| `convenio_modelo`) y `numero`.

### `acceso.version-creada` · versión 1

Lo publica el alta de una versión en borrador (REQ-ACC-002 y REQ-ACC-003). Datos: los de la versión más `conservarHasta`.

Reservados: ninguno.

### `acceso.version-presentada` · versión 1

Lo publica la presentación de una versión ante la AR. Lo usan los avisos de la transición y del silencio de la AR. Datos: los de la versión más `presentadaEl`, `silencioVenceEl` (del modelo, el último de los 15 DH; del procedimiento, `null`) `reemplazaA` (ids de la presentada pendiente que reemplaza) y `correccion` (motivo, si corrige la fecha mal cargada de esa presentada; si no, `null`).

Reservados: ninguno.

### `acceso.version-aprobada` · versión 1

Lo publica el registro del acto de aprobación. Lo usan los convenios a ajustar y la publicación de los textos vigentes. Datos: los de la versión más `aprobadaEl` y `reemplazaA` (la aprobada anterior, o `null`).

Reservados: ninguno.

### `acceso.version-respondida` · versión 1

Lo publica el registro de la respuesta de la AR que observa o rechaza una versión presentada (REQ-ACC-003). Lo usan el seguimiento del convenio modelo y la publicación de los textos vigentes. Datos: los de la versión más `resultado` (`observada` o `rechazada`), `respondidaEl` y `enPlazo` (del modelo, si llegó dentro de los 15 días hábiles y cortó el silencio; del procedimiento, `null`).

Reservados: ninguno.

### `acceso.adenda-registrada` · versión 1

Lo publica la adenda que ajusta un convenio al modelo aprobado (REQ-ACC-003). Datos: los campos comunes más `adendaId`, `convenioId`, `modeloVersionId`, `firmadaEl` y `conservarHasta`.

Reservados: ninguno.

### `acceso.criterios-creados` · versión 1

Lo publica el alta de una versión de los criterios de asignación en borrador (REQ-ACC-009). Datos: `criteriosId`, `empresaId` (la concesionaria), `numero` y `conservarHasta`. No lleva factores ni pesos.

Reservados: ninguno.

### `acceso.criterios-publicados` · versión 1

Lo publica la publicación de una versión (REQ-ACC-009). Datos: `criteriosId`, `empresaId`, `numero`, `publicadaEn` (el instante, el mismo para todos los operadores) y `reemplazaA` (id de la que regía, o `null`). No lleva factores ni pesos: se piden por la API.

Reservados: ninguno.

### `acceso.operador.aptitud` · versión 1

Lo publica cada cambio de la aptitud de un operador en una línea (REQ-ACC-020): «Fiscalización de los operadores» dice cuándo. Lo usa tráfico (T2-21) en todos los ramales de la línea. Datos: `operadorId`, `empresaId` (la concesionaria), `operadorEmpresaId`, `linea`, `numero` (crece de a uno por operador: vale el mayor, aunque llegue antes que otro), `apto`, `desde` (instante desde el que es apto, o no lo es, que puede ser anterior al evento; no cambia si solo cambian las faltas), `detectadaEn` (instante en que lo supo el sistema), `faltas` (`[{ condicion, causa }]`) y `motivo` (las faltas en un texto, `personal-habilitado: vencida; …`, o `null`). **Sin ningún evento de un operador, no es apto.** Son códigos: no lleva nada de la evidencia.

Reservados: ninguno.

### `acceso.condicion-por-vencer` · versión 1

Lo publica la tarea de cada hora, una vez por evidencia, desde 30 días antes de que venza (REQ-ACC-020). Lo usa el envío de los avisos (T2-56). Datos: `operadorId`, `empresaId`, `operadorEmpresaId`, `linea`, `condicion`, `evidenciaId` y `venceEl`.

Reservados: ninguno.

### `acceso.acreditacion-exigida` · versión 1

Lo publica exigir una acreditación más (REQ-ACC-020). Datos: `acreditacionId`, `empresaId`, `codigo` y `exigibleDesde`.

Reservados: ninguno.

### `acceso.acreditacion-retirada` · versión 1

Lo publica dejar de exigirla. Datos: `acreditacionId`, `empresaId`, `codigo` y `retiradaEn`.

Reservados: ninguno.

### `acceso.evidencia-presentada` · versión 1

Lo publica la presentación de una evidencia (REQ-ACC-020 y REQ-ACC-021). Datos: `evidenciaId`, `empresaId` (la de quien la presentó), `operadorEmpresaId`, `linea`, `operadorId`, `unidadId` (`null` si es del operador), `condicion`, `venceEl` y `presentadaEn`. No lleva el archivo, su huella ni el responsable.

Reservados: ninguno.

### `acceso.evidencia-resuelta` · versión 1

Lo publica aceptar, rechazar o revocar una evidencia. Con los de una unidad, tráfico (T2-21) sabe si la habilitación de una locomotora está vigente. Datos: los de la presentada menos `presentadaEn`, más `estado` (`aceptada`, `rechazada` o `revocada`) y `resueltaEn`. No lleva el motivo.

Reservados: ninguno.

### `acceso.unidad-registrada` · versión 1

Lo publica el registro de una unidad (REQ-ACC-021). La tara la usa el tope transitorio del peaje de pasajeros (T2-31). Datos: `unidadId`, `empresaId`, `operadorEmpresaId`, `linea`, `operadorId`, `identificacion`, `tipo` y `taraKg`.

Reservados: ninguno.

### `acceso.unidad-corregida` · versión 1

Lo publica corregir su tipo o su tara, con los mismos datos, ya corregidos.

Reservados: ninguno.

### `acceso.rueda-medida` · versión 1

Lo publica una medición de rueda (REQ-ACC-021; técnico 27.8.2). Datos: `unidadId`, `empresaId`, `operadorEmpresaId`, `linea`, `diametroMm` y `medidaEl`.

Reservados: ninguno.

### `acceso.diametro-minimo-fijado` · versión 1

Lo publica fijar el diámetro mínimo de un tipo de unidad. Datos: `diametroMinimoId`, `empresaId`, `tipo`, `minimoMm` y `rigeDesde`.

Reservados: ninguno.
