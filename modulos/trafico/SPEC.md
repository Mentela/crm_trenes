# Módulo de planificación y supervisión del tráfico

Paquete `@crm/trafico`, esquema `trafico`. Por ahora registra, por línea, la transición (firma del contrato y TdP), la decisión sobre el sistema de tráfico (mantener el STC de BCyL con licencias o un sistema alternativo), su comunicación a la AC con la constancia y su huella, y el reloj que avisa si la comunicación falta; fija la hora de la toma de posesión de cada línea; lleva las circulaciones con una sola máquina de estados, marca las horas con desfase y deja corregir la hora de un paso entre dos personas; planifica los surcos y da el diagrama de cada día; y genera la matriz de cumplimiento del técnico 9.2 y 9.3. Después suma las prioridades, la capacidad, la supervisión de la circulación y lo demás de [plan/requisitos/TRA.md](../../plan/requisitos/TRA.md). Fuentes: contrato 5.2.1 inc. 7, 5.2.2 inc. 2 y 7.7.2; PBCG 3.2.11; técnico 9.2 y 9.3.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests, cada una con su artículo: catálogos (`catalogos.ts`), datos de la decisión y de la comunicación (`decision.ts`), constancia (`constancia.ts`), hora de la toma de posesión (`tomaDePosesion.ts`), máquina de estados y pertenencia de las circulaciones (`circulaciones.ts`), marca de desfase (`desfases.ts`), corrección de la hora de un paso (`correcciones.ts`), horario y vigencia de los surcos (`surcos.ts`) y su recorrido contra la velocidad de la vía (`recorrido.ts`), reloj del día 120 y de la TdP (`reloj.ts`) y matriz del técnico 9.2 y 9.3 (`matriz.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica el evento (`decisiones.ts`, `avisos.ts`, `tomaDePosesion.ts`, `circulaciones.ts`, `correcciones.ts`, `surcos.ts`) y la lectura de los desfases (`desfases.ts`) |
| `src/http/` | `crearPluginDeTrafico(dependencias)`: el plugin de Fastify que monta `apps/api` (T1-84), con sus esquemas (`esquemas.ts`, `esquemasDeLaToma.ts`, `esquemasDeCirculaciones.ts`, `esquemasDeCorrecciones.ts` y `esquemasDeSurcos.ts`) |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/worker.ts` | `suscriptores` y `crearTareasDeTrafico`: `apps/worker` registra los suscriptores y las tareas que arma la función (T1-85, T1-389) |
| `src/contratos.ts` | Lo único que puede importar otro módulo: eventos y tipos públicos |
| `src/matriz.ts` | `pnpm --filter @crm/trafico matriz`: imprime la matriz en Markdown, generada desde `plan/requisitos` |

## Montaje

`crearPluginDeTrafico({ db, almacen, reloj?, tomaDePosesion?, consultasDeRed? })` recibe de la app:

- `db`: el Kysely de la base única.
- `almacen`: el almacén de `@crm/archivos` (S3 con bloqueo de objetos) donde quedan las constancias.
- `reloj` (opcional): de dónde sale «hoy»; por defecto, el del sistema.
- `tomaDePosesion` (opcional; T2-87): `{ actaDeLaRed, concesion: { empresa, tomaDePosesion } }`, con `leerActaConfirmada` de `@crm/red-ferroviaria/consultas`, la empresa concesionaria y el instante de `CONCESION_TOMA_DE_POSESION`. Sin él, las rutas de la toma de posesión, las de las circulaciones, las de las correcciones de hora y las de los surcos no se montan, y cargar o confirmar la hora y programar una circulación responden 503. Pasar una circulación de estado no lo necesita: lee solo `tomas_de_posesion`, así el worker puede hacerlo sin el puerto. Lo conectan la API (T2-89) y los datos de prueba (T2-90).
- `consultasDeRed` (opcional; T2-09): el puerto de la red (`ConsultasDeRed` de `@crm/red-ferroviaria/contratos`, ADR 0009 §2), que se arma con `crearConsultasDeRed`. Usa `tramo` y `velocidadesDeTramo`. Sin él, o sin `velocidadesDeTramo`, crear, versionar y aprobar un surco responden 503 `red-sin-conexion` y no guardan nada; leerlos no lo necesita. Lo conecta T2-48. El worker no lo usa.

En el worker, `crearTareasDeTrafico({ firmaDelContrato, tomaDePosesion, empresa, lineas, reloj?, calendario? })` (`@crm/trafico/worker`) arma las tareas con los datos de la concesión: las dos fechas son civiles (`AAAA-MM-DD`), la TdP posterior a la firma, y las líneas, del catálogo; con datos que no sirven, falla al armarlas. `apps/worker` registra lo que arma esta función, con los datos de su configuración (T1-389).

La transición también se carga por línea con la decisión. Esas fechas son las que muestran las rutas de la decisión (`hitos`); los avisos usan las de la concesión.

## Decisión y comunicación (REQ-TRA-002)

- **Decisión de la línea**: una por línea y empresa (`belgrano`, `san-martin` o `urquiza`). Lleva la firma del contrato y la TdP (posterior a la firma), y cuando se toma, la decisión (`mantener_bcyl` o `sistema_alternativo`) con su fecha (no anterior a la firma), el nombre del sistema (obligatorio para el alternativo, contrato 7.7.2) y el fundamento (licencias, certificaciones y adecuaciones; qué «certificaciones» pide el 7.7.2 no está definido y queda como texto, «Interpretación: validar con el asesor»). Las faltas salen todas juntas en un 422 `decision-invalida`.
- **Comunicación a la AC**: la nota (fecha, no anterior a la decisión ni posterior a hoy, y número de nota o expediente) con su constancia en PDF, JPEG o PNG de hasta 20 MB, que tiene que ser del tipo declarado. La constancia se sube al almacén antes de abrir la transacción, con huella SHA-256 y bloqueo en modo compliance (REQ-PLA-008); el registro guarda clave, versión, huella, tamaño y lo que se comunicó (decisión y sistema). Se comunica la versión de la decisión que vio la persona: si cambió, 409.
- **Comunicación vigente**: la última comunicación (por fecha de la nota, y a igual fecha por orden de registro) informó la decisión y el sistema actuales; los hitos se cumplen con la primera de la racha final de comunicaciones que los informaron. Si la línea cambia de decisión o de sistema después de comunicar, o vuelve a una que ya había comunicado antes de otra, hace falta comunicar de nuevo (contrato 5.2.2 inc. 2).
- **Reloj** (`@crm/plazos`, hora argentina): desde la firma, el día 120 (PBCG 3.2.11) vence al final de ese día y la TdP, al final del día anterior. Cada respuesta trae el estado de los dos hitos (`en_curso`, `por_vencer` desde 30 días antes, `vencido` o `cumplido` con la comunicación vigente). La tarea `trafico.avisos-de-comunicacion` corre todos los días a las 6:23.
- **Avisos** (`trafico.avisos_de_comunicacion`), a cada línea sin comunicación vigente:
  - **Antes de cada hito**, 30 y 7 días, un aviso por umbral. Es un **umbral propio**: el pliego fija el plazo, no la anticipación. Son días civiles hasta el último día para comunicar (para la TdP, el anterior a ella); T1-387 fija los mismos para STC.
  - **Vencido cada hito** (desde el día 121 y desde el día de la TdP), uno por hito cada día hábil administrativo (`calendarioAdministrativo` de `@crm/plazos`; sin los feriados puente ni los asuetos, que se cargan por año) mientras siga así.
  - **Toda línea de la concesión avisa**, tenga o no la decisión cargada, con la firma y la TdP de la concesión. `falta` dice `decision` (no hay registro, o hay uno sin decisión tomada) o `comunicacion`. Si las fechas del registro de la línea son otras, se usan las de la concesión y la diferencia queda en el log del worker (`warn`). Una decisión de otra empresa o de una línea que no se pasó sigue avisando con sus propias fechas.
  - Cada aviso se guarda una sola vez por línea (índices únicos: hito, umbral y vencimiento, o hito y día), también con dos corridas a la vez, y se audita y se publica en la misma transacción. Con otras fechas, el hito nuevo vuelve a avisar.

## Hora de la toma de posesión de cada línea (REQ-TRA-001)

Contrato 5.5.2 y 7.1.1; técnico 9.1.1 a 9.1.3. Cada línea tiene un solo instante de toma de posesión: separa la circulación propia de la de BCyL.

- **La fecha es la del acta confirmada de la red** (`actaDeLaRed`). Se lee una sola vez, al cargar la hora, en READ COMMITTED y en este orden: candado propio de la línea, lectura del acta (toma el candado de la red y espera a una confirmación en curso), comparación, y recién ahí se escribe y se audita. Sin acta confirmada, 409 `sin-acta-confirmada`; con otra fecha, 409 `fecha-distinta-de-la-del-acta`; sin el puerto, 503 `acta-de-la-red-sin-conexion`; si la lectura falla, sale su error. Quedan guardadas la fecha y la referencia del acta. Confirmar no la vuelve a leer: el acta confirmada no cambia.
- **La hora la carga la concesionaria con su respaldo**, el documento que la dice, escrito como texto. El pliego no la da y nunca se completa sola: ni con 00:00 ni con la de la configuración. «Interpretación: validar con el asesor».
- **Tiene que haber pasado:** una hora posterior al reloj del módulo da 422 al cargarla, también como cambio; la del mismo instante, no. Al confirmar no se vuelve a mirar: se confirma después de cargarla, y la base exige `toma_de_posesion <= cargado_en`.
- **La confirma otra persona** (403 `separacion-de-funciones` si es la misma, también con el id en otras mayúsculas o con espacios) y ahí rige. Una hora sin confirmar por línea (409); se descarta con motivo, también quien la cargó.
- **Cambiarla** exige motivo (422) y la misma confirmación. Si no se dice nada, no se corre más tarde que un hecho propio de la línea: 409 `circulaciones-propias-antes`, al cargar el cambio y otra vez al confirmarlo, con el candado de la línea tomado. Frenan el primer hecho de cada tren y todo otro paso propio, salvo uno con una hora anterior a las de todos los pasos previos de su tren: no pudo pasar antes que ellos, así que alguna de esas horas está mal. Puede ser la suya o la de los previos: con pasos de 14:05, 10:10, 10:20 y 10:30 y la toma a las 10:00, un cambio a las 10:20 no da 409 y pasa a BCyL el hecho de las 10:10, que tenía la hora bien. Por eso los números lo cuentan. Un pedido que quedó con un hecho propio antes se descarta. Más temprano sí se puede: lo que queda después pasa a propio. `tomas_de_posesion` tiene una fila por línea, que sube de versión; los pedidos confirmados son el historial.
- **Qué cambia de lado:** el pedido y la toma traen `cambianDeLado`, cuántos trenes y cuántos hechos pasan a propios y a BCyL, y desde qué lado: `pendiente` en la primera hora de la línea, el otro lado en un cambio. Van siempre las dos filas, también en cero. Un tren cambia con su primer hecho. Cuenta también los hechos que no frenan el cambio. Se cuentan al pedir la hora y otra vez al confirmarla, con el candado de la línea tomado, y quien confirma los ve antes en `GET /trafico/pedidos-de-toma-de-posesion/:id`.
- **Quién ve los números, la aceptación y los motivos:** quien ve los trenes de todos. Un operador ve solo los de su empresa, aunque tenga a la concesionaria en su alcance (contrato 7.2.10.2), así que lee la hora, la versión y el respaldo con `cambianDeLado`, `aceptaPropiasAntes`, `motivo` y `motivoDelDescarte` en `null`, en el detalle y en el listado, de pedidos y de tomas (la toma no lleva motivos). Los números son de toda la línea y le dirían cuántos trenes corren los demás, la aceptación le diría que los hay, y el texto libre puede repetir los números del 409.
  - **Para un operador, `null` quiere decir «no se muestra», no «no hay»:** los cuatro van siempre así, haya o no motivo, y nunca en cero ni en `false`.
  - **Para quien ve todo, `null` quiere decir «no hay»:** `motivo`, si la hora se cargó sin él; `motivoDelDescarte`, si no está descartada; `cambianDeLado`, si el pedido es anterior a la migración `0007`. `aceptaPropiasAntes` es siempre `true` o `false`.
  - Lo decide `soloVeLasSuyas`, la misma función que decide qué circulaciones ve. Al subcontratista no lo recorta: con toda la línea en su alcance ya ve cada circulación, y si está limitado a un ramal no ve la hora (404). Los números que dicen los 409 y las respuestas de escritura llegan solo a la concesionaria.
- **Si los números cambiaron** entre el pedido y la confirmación, 409 `cambiaron-los-numeros`, que dice los de antes y los de ahora: se descarta el pedido y se pide de nuevo. Un pedido anterior a la migración `0007` no los tiene (`null`): la aplicación tampoco deja confirmarlo, con el mismo 409. Lo exige solo ella; la base no lo impide.
- **La hora que cuenta es la que vale:** si la de un paso se corrigió entre dos personas (sección «Corrección de la hora de un paso»), el 409 `circulaciones-propias-antes` y los números usan la corregida. Por eso, si se confirma una corrección mientras hay una hora pedida y cambia lo que contaba, confirmar esa hora da 409.
- **Los mismos números con otros trenes también dan 409.** Dos correcciones se pueden compensar, así que el pedido guarda además la huella de cuáles cambian de lado y a cuál (`huella_de_los_cambios`, migración `0008`). No sale en ninguna respuesta. Un pedido anterior a esa migración no la tiene y tampoco se confirma.
- **Lo que no cuenta:** lo que pasó y además se recibió después del pedido. La hora pedida ya pasó, así que eso es del concesionario con cualquiera, y si contara no se podría confirmar la primera hora de una línea con trenes en marcha. Un hecho anterior al pedido que llega tarde sí cuenta, y hace pedir de nuevo.
- **Volver atrás una hora mal confirmada** (contrato 5.5.2): con `aceptaPropiasAntes: true`, quien pide acepta expresamente que hechos ya propios pasen a BCyL, y no se aplica el 409 `circulaciones-propias-antes`. Va siempre con motivo (422) y respaldo, y lo confirma otra persona sobre esos números. Vale para un cambio y para corregir la primera hora cargada. La auditoría y los tres eventos llevan los números y la aceptación. «Interpretación: validar con el asesor».
- **Quién escribe:** rol `concesionario`, sin `subcontratista` ni `operador` sumados, y de la empresa concesionaria. Los demás, 403; en las rutas por id, 404 si está fuera de su alcance.
- **Diferencia con la configuración:** si el instante no es el de `CONCESION_TOMA_DE_POSESION`, manda el de la línea y las respuestas traen `diferenciaConLaConfiguracion` (la configurada y los segundos). No bloquea. Va solo en las respuestas: no se guarda ni sale en la auditoría ni en los eventos, porque se calcula con la configuración del momento.
- **Anterior o posterior:** `respectoDeLaToma(hecho, tomaDePosesion)`, en el dominio, compara la hora del hecho, no la de carga. El mismo instante de la toma ya es posterior. Quien la necesite lee `tomas_de_posesion`, nunca el acta.
- **Lo que llega antes de fijar la hora** se guarda como «pendiente de la toma de posesión» (sección siguiente).
- No reemplaza la `tomaDePosesion` de la decisión del sistema, que es una fecha civil prevista para el reloj de la comunicación.

## Circulaciones (REQ-TRA-004, REQ-TRA-036 y REQ-TRA-001)

Técnico 9.1.1 a 9.1.3 y 9.2.1 inc. 1 y 3; contrato 5.5.2 y 7.2.10.2.

- **Una sola máquina de estados** en las tres líneas: `programada` → `alistada` → `lista_para_partir` → `con_auv` → `en_marcha` → `arribada` → `cerrada`. Se cancela hasta `con_auv`; un tren que ya salió, arriba. Lo demás, 409 `transicion-no-permitida`, con el motivo y a qué estados sí pasa. La tabla está en el dominio (`TRANSICIONES`) y la base la exige igual. El estado es el de la última transición: no se guarda aparte.
- **Cada transición guarda** quién, la hora del hecho (la de origen), la de recepción (el reloj del módulo) y la fuente. Las dos horas se guardan como llegan y una hora corrida no se rechaza: queda marcada (sección «Hora oficial y desfases»). Se muestran en la hora oficial argentina, al segundo; la base conserva los milisegundos.
- **La fuente sale del canal, nunca del cuerpo:**

| Fuente | Canal | Quién | A qué estados |
| --- | --- | --- | --- |
| `cct` | `POST /trafico/circulaciones` | La concesionaria | `programada` |
| `operador` | `POST …/:id/informes-del-operador` | El rol `operador` de la empresa que corre el tren | `alistada`, `lista_para_partir` y `arribada`; los otros, 403 |
| `carga_manual` | `POST …/:id/transiciones` | La concesionaria: `concesionario`, sin `operador` ni `subcontratista` sumados | Todos |
| `stc` | `transicionarCirculacion(trx, { reloj }, { tipo: "stc" }, id, …)`, para un suscriptor | `sistema:stc` | Todos |

- **De quién es cada hecho** (contrato 5.5.2), por la hora que vale (la corregida, si la tiene) contra la fila de la línea en `tomas_de_posesion`, nunca el acta: `propia` si es posterior o del mismo instante, `bcyl` si es anterior, `pendiente` si la línea todavía no tiene su hora fijada. **Se calcula al leer y no se guarda:** al fijar o cambiar la hora, lo ya cargado se resuelve solo. Por eso no va a la auditoría; el evento lleva la del momento en que se publica. Programar no es un hecho de la operación: `null`, y se admite antes del acta.
- **De quién es la circulación:** la de su **primer hecho, por orden**: el primer paso después de la programación (`orden` 2), no el de hora más temprana. Así una hora corrida en otro paso afecta solo a ese paso, y una llegada informada con la fecha vieja no le pasa a BCyL un tren propio. Un tren que ya operaba antes de la toma no cuenta como propio, aunque cada hecho posterior sí lo sea. «Interpretación: validar con el asesor».
- **Si la hora corrida es la del primer hecho,** el tren queda del lado que dice esa hora: no se rechaza ni se corrige sola, y dos personas la pueden corregir (sección siguiente). La respuesta lo deja ver en `primerHecho` (`hacia`, `fuente`, `horaDelHecho`, `horaDeRecepcion` y `horaCorregida`), también en el listado; `null` si solo está programada. Ahí está también la marca, `desfaseSegundos`, y `?primerHechoConDesfase=true` lista solo esos trenes.
- **Un tren se programa una sola vez:** 409 `circulacion-ya-programada` si hay otro sin cancelar con la misma línea, ramal, número, operador y salida, también si ya cerró. Se mira con el candado de la línea tomado, así un doble clic no pasa. El número se guarda sin los espacios de los bordes. La salida va al segundo, como se muestra: con una fracción distinta de cero, 422, sin truncarla. Una guardada con fracción antes de la migración `0007` queda como vino y cuenta como la misma salida. Uno cancelado se puede volver a programar. El detalle del 409 nombra el otro tren y solo sugiere cancelarlo si desde su estado se puede (`TRANSICIONES`); si no, dice que ya salió y que se revise la salida o el número. La base no lo exige con una restricción: la cancelación está en otra tabla.
- **Candado:** cada transición, y programar, toma el de la línea, el mismo de la toma de posesión, y recién ahí lee el estado y la hora que rige. Necesita READ COMMITTED.
- **Un operador** se autoriza por `operador_empresa_id`, no por la concesionaria, y ve e informa solo las de su empresa, aunque tenga otras en su alcance: 404.
- **Sin cubrir todavía:** no se controla que el ramal y el operador existan, ni que el tren tenga surco (la habilitación es de T2-21); una AUV anulada sin reemplazo no vuelve el tren a `lista_para_partir` (T2-13).

## Corrección de la hora de un paso (REQ-TRA-001)

Contrato 5.5.2; técnico 9.2.5. De la hora del primer paso sale si responde BCyL o el concesionario, y los pasos no se editan ni se borran. «Interpretación: validar con el asesor»: el pliego no dice cómo se corrige.

- **Entre dos personas de la concesionaria:** una la pide, con la hora corregida, el motivo y el respaldo, y otra la confirma (403 `separacion-de-funciones` si es la misma). Mientras está pedida no cambia nada. Se descarta con motivo, también quien la pidió.
- **No toca el paso:** es un registro aparte que lo apunta. La hora original, su auditoría y su marca de desfase quedan como estaban: `horaDelHecho` es siempre la original y `horaCorregida`, la que vale, o `null`. El filtro `primerHechoConDesfase` y el listado de desfases tampoco cambian: hablan de lo que se informó.
- **Vale para cualquier paso ya informado,** no solo el primero, y también en un tren cerrado o cancelado. La programación no: no es un hecho de la operación y su hora la puso el sistema (422).
- **La hora corregida** tiene que haber pasado, ir al segundo y no ser la que ya vale: 422 `correccion-invalida`. No se compara con las de los otros pasos del tren, como tampoco se compara la que se informa.
- **Una sin confirmar por paso** (409 `correccion-pendiente`). Una corrección mal hecha se corrige con otra: vale la confirmada de mayor `version`, y todas quedan a la vista.
- **De quién es el hecho** se vuelve a calcular al leer, con la hora corregida; el tren cambia solo con su primer hecho. Sin la hora de la toma fijada sigue `pendiente`, y al fijarla se usa la corregida.
- **Qué cambia de lado:** el pedido y la confirmación traen `cambioDeLado`: `de`, `a`, `cambiaElHecho` y `cambiaElTren`. Se calcula al pedirla y otra vez al confirmarla. Si la hora de la toma cambió en el medio y ya no es lo mismo, 409 `cambio-de-lado-distinto`: se descarta y se pide de nuevo.
- **Pasar un tren propio a BCyL** no pide una aceptación aparte, como al cambiar la hora de la toma: el motivo y el respaldo son siempre obligatorios, y quien confirma ve de qué lado a cuál pasa.
- **Candado:** pedir, confirmar y descartar toman el de la línea, el mismo de las transiciones y de la hora de la toma.
- **Quién escribe:** `concesionario`, sin `operador` ni `subcontratista` sumados. El operador que informó el paso, 403; sobre un tren que no ve, 404.
- **Quién ve:** quien ve el tren. Un operador, las de los suyos: la hora original, la corregida, el cambio de lado, los estados, las fechas y los ids de quienes la pidieron y respondieron. `motivo`, `respaldo` y `motivoDelDescarte` le van siempre en `null`, que ahí es «no se muestra» y no «no hay», porque un texto libre puede hablar de trenes ajenos (contrato 7.2.10.2).
- **Todo lo que decide de quién es un hecho** lee la vista `trafico.pasos_de_circulacion` y su `hora_vigente`, nunca `hora_del_hecho` de la tabla.

## Surcos y diagrama de cada día (REQ-TRA-005)

Técnico 3.1 inc. 1; reglamento operativo de San Martín y Urquiza, introducción inc. k; contrato 7.2.10.2. Un surco es el recorrido y el horario planificados de un tren: operador, tipo (carga, pasajeros, servicio, zorra o maquinaria), origen, destino, recorrido por ramal y km con la hora en cada punto, y vigencia.

- **Nada se edita:** cada cambio es una versión nueva, con el horario entero. Un tren es un solo surco por línea y operador (409), y su tipo no cambia con las versiones: para corregirlo se da de alta de nuevo (abajo). Una versión con `circula: false` lo saca de circulación, y después puede volver con otra. En el alta, `circula: false` da 422: no hay surco de un tren que nunca circuló.
- **Vigencia por día argentino,** según el día en que sale el tren. Una versión se registra antes de que empiece ese día: lo que regía un día que ya empezó no cambia nunca. Rige la versión de mayor número entre las que valen y ya empezaron, y `rige` dice desde y hasta qué día. No quedan huecos ni superposiciones, porque no se guarda el fin: sale de las demás versiones (vista `vigencias_de_surco`).
- **Un tipo mal cargado se corrige** dando de alta el mismo tren con otro tipo, cuando el surco anterior ya no circula o no llegó a regir (T2-118). El nuevo queda en lugar del anterior (`reemplaza_a` en la base y `reemplazaA` en la auditoría), que sigue entero, con su tipo: el diagrama de un día pasado dice lo que circuló ese día y con qué tipo. Pasos:
  - Si circula, se saca de circulación con otra versión (`circula: false`) y el alta va desde ese día o después. En uno de pasajeros esa versión lleva su acto: mientras lo espera, el 409 del alta dice que falta registrarlo, no que se la descarte, porque sin ella el tren sigue circulando.
  - Si tiene otra versión de pasajeros que todavía se puede aprobar, se descarta antes. Cuenta cualquiera sin su acto, sin descartar, que no haya empezado y sin una posterior aprobada, y no solo la última: si la última se venció, al descartarla la anterior se puede aprobar, y con el alta ese trámite se perdería. Se descartan desde la última, y el 409 dice cuál. Si ninguna se puede aprobar, las vencidas sin su acto no hace falta descartarlas.
  - El nuevo no circula ningún día en que circula uno anterior, tampoco con una versión posterior (409 `tren-con-surco`). En el anterior ya no se cambia, ni se aprueba ni se descarta nada (409 `surco-reemplazado`).
  - **Si el anterior es de pasajeros, el alta lleva `motivoDeLaCorreccion`** (422 si falta): con otro tipo el tren circula sin el acto que lo aprueba, y lo cambia una sola persona. En las demás correcciones es opcional, y en un alta que no corrige nada, 422. El texto es reservado (abajo, «Textos escritos a mano»). La base también exige que esté.
  - **El historial:** cada surco nombra al otro con su tipo, en `reemplazaA` y `reemplazadoPor`, también en las listas y en el diagrama. La lectura de uno solo trae además `historial`: todos los surcos del tren, el último primero, con su tipo, los días en que rigió cada versión, su acto y el motivo. Los tres van solo si hay algo que decir: al que no puede ver el otro surco no se le dice que está, ni que hay un motivo (contrato 7.2.10.2).
  - **El sistema no detecta un tipo mal puesto.** Un tren de pasajeros cargado como carga, desde cero o por corrección, circula sin el acto que lo aprueba. Lo que hay es el motivo, la auditoría y el historial.
  - Con el mismo tipo no hay alta nueva: es otra versión.
  - **Nunca hay dos a la vez, y lo exige la base:** dos índices únicos hacen que los surcos de un tren vayan uno detrás de otro, y los controles que miran otras filas toman antes el candado del surco. Uno de pasajeros corregido no rige sin su acto, y el alta se mide como cualquier otra.
- **Los 409 no cuentan lo que las lecturas ocultan** (contrato 7.2.10.2). A quien está limitado a unos ramales se le explica solo lo que puede ver, y se le dice igual haya o no algo más. Si lo que lo impide es algo que no ve, 409 `tren-no-disponible`, con a quién consultar y nada más:
  - En el alta y al versionar es siempre el mismo cuerpo: ese número no está disponible desde ese día para ese operador en la línea, y puede estar en ramales que no ve. No distingue si el número lo tiene un surco que no ve, si uno anterior todavía circula, si circula una versión que no ve de un surco que sí ve, o si hay una en trámite que no ve. Tampoco dice el tipo ni hasta qué día.
  - Al versionar, aprobar o descartar uno que ya tiene otro en su lugar y no ve el otro: ese surco ya no se puede cambiar. No dice que hay uno nuevo ni que cambió el tipo.
  - Aprobar o descartar un número de versión que no ve contesta lo mismo que uno que no existe.
- **Lo que igual se puede deducir,** porque ocultarlo sería perder el control o decir algo falso: que el número está tomado, porque es único en la línea; probando fechas, desde qué día queda libre; que un surco que ve ya no se puede cambiar; que hay una versión que no ve, por el 404 al cambiar un surco que sí puede leer, por `rige.hasta` y por el salto en los números.
- **Descartar una versión de pasajeros** (T2-118): la última sin su acto, con un `motivo` de una lista cerrada (`rechazada`, `cargada-por-error` o `sin-acto-a-tiempo`). El último vale recién cuando empezó la vigencia (422): antes, el acto todavía puede llegar. Como nunca rigió, no cambia ningún día. Queda en la historia, no se puede aprobar (409 `version-descartada`) y su número no se vuelve a usar. La anterior que siga en trámite vuelve a ser la que se puede aprobar. La que ya tiene su acto, haya regido o no, no se descarta (409 `ya-aprobada`): se carga otra versión. Tampoco la de un tren que no es de pasajeros (409 `no-lleva-aprobacion`). «Interpretación: validar con el asesor».
- **La lista de lo pendiente** separa lo que espera su acto (`sinAprobar=true`) de lo que ya no se puede aprobar, porque empezó su vigencia (`vencidas=true`). Las descartadas y los surcos reemplazados no están en ninguna. El listado sin filtro muestra la última versión sin contar las descartadas.
- **La última que se vio** es lo que manda en `version` quien cambia un surco: la de número más alto que puede ver, descartada o no. A quien está limitado a unos ramales no lo traba una descartada que salía de ellos, y nada le dice que está; la suya se numera después de la más alta de todas, así que **el salto en los números sí deja saber que hubo otra**. Si la última sin descartar está fuera de su alcance, 404. Si mientras se mide el horario alguien carga o descarta otra que esa persona ve, 409. Un descarte hecho antes de mandar el cambio, pero después de haber leído el surco, no se nota: el número es el mismo, y no se pierde nada, porque la descartada no regía.
- **Días:** los de la semana en que sale. No distingue feriados. «Interpretación: validar con el asesor».
- **Pasajeros:** la versión no vale hasta que se registra el acto de la autoridad concedente, con su fecha y el documento del acuerdo con el prestador. Va sobre la última versión y antes de que empiece su vigencia (409 `vigencia-ya-empezada`). Si la versión que se quiere aprobar ya tiene una posterior, 409 `version-reemplazada`: dice cuál es la última y qué hacer, registrar el acto sobre esa o cargar el horario aprobado como otra versión. Mientras tanto sigue rigiendo la anterior. Dejar de circular también se aprueba.
- **Contra la velocidad de la vía** (REQ-RED-010): entre cada par de puntos de un ramal, el tiempo no puede ser menor que la suma de lo que lleva cada pedazo a su velocidad máxima, con las precauciones. Si no alcanza, 422 `surco-mas-rapido-que-la-via` con los km que lo impiden, su velocidad y el boletín. El tiempo tiene que alcanzar entero: con un segundo menos se rechaza. En doble vía vale la menor de las dos, y si falta la de una, la que se sabe es el tope. Por una precaución B no se pasa. Una precaución que empieza cuando el tren ya llegó al segundo punto y termina antes de que vuelva a salir del primero, el próximo día que circula, no cuenta: ninguna pasada la encuentra. Se lee todo en una sola foto de la base.
- **El tren que pasa la medianoche entre dos puntos:** no se sabe en qué km lo encuentra, así que cada km de ese pedazo vale con la **menor** de las velocidades y de las precauciones de todos los días en que el tren está ahí (dos, o más si pasa más de una medianoche). Si esa noche un tramo mejora y otro empeora, puede pedir más tiempo del que haría falta: es lo conservador, y se afina con un punto en el medio. Llegar o salir a las 00:00 ya es el día siguiente. Los km que uno de esos días no son de ningún tramo, o no tienen velocidad, son km sin velocidad. Un punto tiene que ser de la red el día en que el tren está ahí: el origen, el día en que sale; el destino, el día en que llega; una parada que pasa la medianoche, los dos.
- **Se mide toda la vigencia con lo que la red ya tiene cargado:** el primer día que circula el tren y el primero que circula después de cada cambio con fecha posterior (una velocidad que baja, un tramo que se corre o deja de ser de la concesión, una precaución). El 422 dice «Desde el» y el día de salida en que deja de cumplir: si la precaución empieza cuando el tren ya pasó, el próximo día que circula. Una versión rige sin fin, así que no se puede cargar una que cumple solo hasta ese día: el horario tiene que servir desde que empieza, o empezar otro después. El puerto de la red contesta cómo está un día y no lista sus cambios: se leen los primeros 31 días uno por uno, el último posible (2999-12-31, que también es la última `vigenteDesde` que se acepta) y, por cada cambio que aparece, ese día y el anterior. Se mira la vigencia de cada tramo que el recorrido atraviesa, tenga o no un punto en él, y cada uno de los 31 días se compara con el anterior: la red, al dar de baja un tramo, no le pone fin a su velocidad. Por cada tramo se pregunta una sola vez. Se escapa un tramo, una velocidad o una precaución que ya tiene cargados su principio y su fin y cae entero más allá de esos 31 días, si no toca ninguno de los días leídos: por ejemplo, una precaución que dura una semana y empieza dentro de dos meses
- **Donde falta la velocidad es «sin dato»,** nunca la del km de al lado ni la de la otra vía: 422 `km-sin-velocidad`, que dice cuáles son. Se puede aceptar expresamente (`aceptaKmSinVelocidad`), y quedan a la vista en `kmSinVelocidad`. `sin-via` son km que no son de ningún tramo, como un salto de progresivas. **Aceptarlos no tapa lo que sí se sabe de ellos:** la velocidad de la otra vía y la de una precaución A igual cuentan, y si no alcanza el tiempo el 422 las nombra, con su boletín. Una precaución que cae sobre un salto de progresivas pide unos minutos de más, porque esos km no se recorren: es lo conservador. «Interpretación: validar con el asesor».
- **Se acepta cada km por su motivo.** Un `sin-dato` aceptado no cubre un `sin-via`, ni al revés: que falte cargar la velocidad y que ya no haya vía son dos hechos distintos. Si mientras se tramita un horario de pasajeros cambia el motivo, la aprobación da 422 `km-sin-velocidad` con esos km y el de ahora, y para aceptarlos se carga otra versión. El 422 del alta y el de otra versión también dicen los dos si unos km son una cosa primero y la otra después. «Interpretación: validar con el asesor».
- **Un punto fuera de la red,** o en un ramal de otra línea, 422 siempre. Un punto justo en el borde de un tramo es de ese tramo, aunque el recorrido no entre en él: con tramos del km 0 al 20 y del 21 al 60, un tren puede salir del 20.
- **Hasta 15 ramales por surco** (422). De cada ramal se lee la red 32 veces o más, con una conexión tomada: medido con la red real, cerca de 0,1 s por ramal, 1,3 a 1,8 s con 15.
- **La hora con que se registra es la de la base.** Rechaza una que se aparte más de cinco minutos de la suya, y la API contesta 503 `reloj-desfasado`. Que un día todavía no empezó se mira contra esa hora: ese es el límite, cinco minutos alrededor de la medianoche si los relojes no coinciden. La aplicación la mira al entrar a la transacción y otra vez después de auditar, que puede esperar: un cambio que cruza la medianoche no toca un día ya empezado.
- **Una lista más larga que la admitida** (más de 200 puntos o de 7 días) da 400 con una sola falta, sin mirar cada elemento.
- **Un id mal escrito** contesta lo mismo que uno que no existe: 404 en las rutas por id y una página vacía en `despuesDe`. No llega a la base.
- **Al aprobar se vuelve a medir,** porque la red pudo cambiar durante el trámite.
- **Candado:** versionar, aprobar y descartar toman el del surco; el alta, el del tren y el del surco que corrige. De dos cambios a la vez sobre la misma versión entra uno, y el otro recibe 409.
- **Quién escribe:** `concesionario` de la concesionaria, sin `operador` ni `subcontratista` sumados; si no, 403. Todos los ramales del recorrido tienen que estar en su alcance (404).
- **Quién ve:** un operador o un subcontratista, solo los surcos de los trenes que corre su empresa, sin `acto` ni `acuerdoConElPrestador`, que le van en `null`. El `texto` del motivo de una corrección lo lee solo la concesionaria; a los demás, también la CNRT, les va en `null` con su `id`: saben que está y que no se les muestra. Los demás, los de su alcance. Quien está limitado a unos ramales ve solo las versiones que no salen de ellos. Con `sinAprobar`, un surco sale solo si la pendiente es su última versión real: si la última no la puede ver, el surco no está en la lista, y nada le dice que hay otra. **`rige.hasta` sí lo deja saber:** la versión que ve termina el día en que empieza otra que no ve. No se oculta, porque decir que sigue sin fin sería falso.
- **Las lecturas** calculan la vigencia solo de las versiones que devuelven, por índice, y no de toda la tabla.
- **Sin cubrir todavía:** un cambio que se carga en la red **después** de guardar el surco no lo vuelve a medir ni avisa (solo se vuelve a medir al aprobarlo); no se controla que el operador exista, ni la carga por eje (T2-21), ni que dos ramales se toquen donde el tren pasa de uno a otro, ni los cruces entre surcos (T2-10 y T2-11). Un surco es de una sola línea.

## Hora oficial y desfases (REQ-TRA-036)

Reglamento operativo de San Martín y Urquiza, art. 30 y 32 (un reloj se ajusta si difiere en más de 30 segundos); Belgrano, art. 135.

- **La marca:** `desfaseSegundos`, la hora de origen menos la de recepción, si pasa de 30 segundos; justo 30 no. Nula si no. Positiva, la de origen está adelantada; negativa, es anterior. Está en cada paso y en `primerHecho`, y en la auditoría de cada transición, porque sale de dos horas que no cambian. No va en el evento, que lleva las dos horas al segundo.
- **Se marcan** los datos de los tres canales (`stc`, `operador` y `carga_manual`). La programación no: se hace en este sistema.
- **No dice la causa.** Una hora adelantada solo la explica un reloj o un error al escribirla. Una anterior también puede ser un aviso que llegó tarde, y lo que el CCT carga después de ocurrido queda marcado casi siempre. Por eso el listado cuenta los dos casos por separado y por fuente. «Interpretación: validar con el asesor».
- **La calcula la base** en `desfase_segundos`, una columna generada (migración `0006-desfases-y-tren-unico.sql`): quedan marcadas también las filas anteriores y nadie la escribe. Las respuestas y la auditoría leen esa columna, la misma por la que se filtra, y no la recalculan. `desfaseEnSegundos`, en el dominio, es la regla escrita: un test la compara con la base.
- **Límite:** la marca compara contra el reloj del servidor, y supone que está sincronizado con la hora oficial. Si el servidor está corrido, marca lo que está en hora y deja pasar lo corrido. Este módulo no lo controla: sincronizar los servidores y vigilarlos lo hace una persona, y es una condición antes de producción y de la primera toma de posesión en [plan/handoff-cierre.md](../../plan/handoff-cierre.md).
- **El listado,** `GET /trafico/circulaciones/desfases?dia=&linea=`: por día argentino **de recepción** (la de origen es la que puede estar corrida); sin `dia`, hoy. Un día que no existe o que todavía no llegó en la Argentina, 422 `dia-invalido`. Por línea y fuente, y cada operador es una: cuántos datos mandó, cuántos adelantados y atrasados, la mayor diferencia de cada lado y cuántos de los marcados son el primer paso de su tren. No está paginado: hay a lo sumo una fila por línea, fuente y operador.
- **`sinDatos`** es una lista de `{ linea, fuente }`: en esa línea, ese día, no llegó ningún dato de esa fuente, dentro de lo que el usuario ve; no se sabe si está en hora. Así, sin filtrar, una línea en hora (no figura) se distingue de una de la que no llegó nada. Van las líneas del alcance del usuario, o solo la pedida, y salen de su permiso, no de los datos: lo que informaron otros no cambia la lista. El STC sale ahí, en cada línea, mientras T2-12 y T2-13 no fijen su contrato.
- **La fila `operador` de `sinDatos`** dice que ese día ningún operador que el usuario ve informó un paso en esa línea; para un operador, que no informó él. No nombra a ninguno ni dice que falte un informe: puede no haber tenido trenes, y el sistema no sabe quién debía informar. Si uno solo informó, la fila no está, y eso no dice nada de los demás. Lo mismo `carga_manual`: se usa cuando hace falta, y que no haya no es una falta.
- No corrige ninguna hora. Una que dos personas corrigieron sigue en el listado y con su marca: es lo que mandó la fuente.

## Matriz del técnico 9.2 y 9.3

`dominio/matriz.ts` lista cada inciso del técnico 9.2.1 (1 a 6), 9.2.2 a 9.2.6, 9.3.1 (1 a 3) y 9.3.2 con los requisitos cuya `Fuente` lo cita y su estado (`cubierto` si todos están hechos, `en-curso` si alguno avanzó, `pendiente` o `sin-requisitos`). Lee las citas que siguen a «técnico» hasta que cambia el documento o el segmento (`;`), sin lo que está entre paréntesis o comillas; un artículo citado sin inciso cubre todos sus incisos. Se genera cada vez desde `plan/requisitos/*.md` (TRA.md y los demás): no se guarda una copia.

## Rutas

| Ruta | Permiso | Qué hace |
| --- | --- | --- |
| `GET /trafico/decisiones-de-sistema` | leer `trafico.decision-de-sistema` | Listado filtrado por el alcance en SQL (`filtroDeAlcance`: empresa y línea; un usuario restringido a ramales no ve decisiones de la línea entera), por `linea`, paginado por id (`despuesDe`, `limite` hasta 200) |
| `POST /trafico/decisiones-de-sistema` | escribir `trafico.decision-de-sistema` | Alta; la empresa es la del usuario y la línea tiene que estar en su alcance; una segunda decisión de la misma línea, 409 |
| `GET /trafico/decisiones-de-sistema/:id` | leer `trafico.decision-de-sistema` | Detalle con comunicaciones y reloj; 404 si no existe o es de otro alcance |
| `PATCH /trafico/decisiones-de-sistema/:id` | escribir `trafico.decision-de-sistema` | Edición con `version` (409 si es vieja); la empresa no cambia y la línea nueva también pasa por `exigir`; una decisión ya comunicada a la AC no cambia de línea (409) |
| `POST /trafico/decisiones-de-sistema/:id/comunicaciones` | escribir `trafico.decision-de-sistema` | Comunicación a la AC con la constancia en base64; una nota con fecha anterior a la de la última comunicación de la decisión, 422 |
| `GET /trafico/avisos-de-comunicacion` | leer `trafico.decision-de-sistema` | Avisos de la empresa del usuario, dentro de su alcance de líneas; solo su concesionario (los demás roles, 403), por `linea`, paginado (`despuesDe` es el `siguiente` opaco de la página anterior, 400 si no; `limite` hasta 200). Primero los de las líneas que hoy no tienen comunicación vigente (`resuelto: false`) y, en cada grupo, los últimos emitidos. `restanteDias` se cuenta a hoy: negativo si el hito ya pasó |
| `GET /trafico/tomas-de-posesion` | leer `trafico.toma-de-posesion` | La que rige en cada línea del alcance, por `linea`; a lo sumo tres, sin páginas |
| `GET /trafico/tomas-de-posesion/:id` | leer `trafico.toma-de-posesion` | Una; 404 si no existe o es de otro alcance |
| `GET /trafico/pedidos-de-toma-de-posesion` | leer `trafico.pedido-de-toma-de-posesion` | Las horas cargadas del alcance, las últimas primero, por `linea` y `estado`, en páginas (`despuesDe` es el id de la última, `limite` hasta 200; con el id de un pedido ajeno contesta igual que con uno que no existe) |
| `POST /trafico/pedidos-de-toma-de-posesion` | escribir `trafico.pedido-de-toma-de-posesion` | Carga la hora: `{ linea, fechaDelActa, hora, respaldo, motivo?, aceptaPropiasAntes? }`. Queda pendiente y dice qué cambia de lado |
| `GET /trafico/pedidos-de-toma-de-posesion/:id` | leer `trafico.pedido-de-toma-de-posesion` | Una hora cargada, con su `linea` |
| `POST /trafico/pedidos-de-toma-de-posesion/:id/confirmacion` | escribir `trafico.pedido-de-toma-de-posesion` | La confirma otra persona; responde la toma de posesión que rige, con lo que cambió de lado; 409 si los números ya no son los del pedido |
| `POST /trafico/pedidos-de-toma-de-posesion/:id/descarte` | escribir `trafico.pedido-de-toma-de-posesion` | La descarta, con motivo |
| `GET /trafico/circulaciones` | leer `trafico.circulacion` | Las del alcance (empresa, línea y ramal), las últimas programadas primero, por `linea`, `estado` y `primerHechoConDesfase`, en páginas. `despuesDe` con el id de un tren ajeno contesta igual que con uno que no existe |
| `POST /trafico/circulaciones` | escribir `trafico.circulacion` | Programa una: `{ linea, ramal, tren, operadorEmpresaId, salidaProgramada }`; si ya está, 409 |
| `GET /trafico/circulaciones/:id` | leer `trafico.circulacion` | Una, con su `linea` y todas sus transiciones |
| `POST /trafico/circulaciones/:id/informes-del-operador` | escribir `trafico.circulacion` | Un paso informado por el operador: `{ estado, horaDelHecho, motivo? }` |
| `POST /trafico/circulaciones/:id/transiciones` | escribir `trafico.circulacion` | Un paso cargado a mano por el CCT, con el mismo cuerpo; cancelar pide motivo |
| `GET /trafico/circulaciones/desfases` | leer `trafico.circulacion` | Las fuentes con desfase de un día, por `dia` y `linea`, dentro del alcance |
| `GET /trafico/pedidos-de-correccion-de-hora` | leer `trafico.pedido-de-correccion-de-hora` | Las correcciones de los trenes del alcance, las últimas primero, por `linea`, `estado` y `circulacionId`, en páginas |
| `POST /trafico/pedidos-de-correccion-de-hora` | escribir `trafico.pedido-de-correccion-de-hora` | Pide corregir la hora de un paso: `{ linea, transicionId, horaCorregida, motivo, respaldo }`. La `linea` es la del tren (422 con otra): la usa el modo degradado (ADR 0019) |
| `GET /trafico/pedidos-de-correccion-de-hora/:id` | leer `trafico.pedido-de-correccion-de-hora` | Una, con su `linea` |
| `POST /trafico/pedidos-de-correccion-de-hora/:id/confirmacion` | escribir `trafico.pedido-de-correccion-de-hora` | La confirma otra persona; dice si el tren cambia de lado, y de cuál a cuál |
| `POST /trafico/pedidos-de-correccion-de-hora/:id/descarte` | escribir `trafico.pedido-de-correccion-de-hora` | La descarta, con motivo |
| `GET /trafico/surcos` | leer `trafico.surco` | Los del alcance con su última versión, los últimos cargados primero, por `linea`, `sinAprobar` y `vencidas`, en páginas |
| `POST /trafico/surcos` | escribir `trafico.surco` | Alta: `{ linea, tren, tipo, operadorEmpresaId, vigenteDesde, dias, recorrido: [{ ramal, km, hora, salida? }], aceptaKmSinVelocidad?, motivoDeLaCorreccion? }`. Las horas son `HH:MM`, con `+1` si son del día siguiente al de la salida |
| `GET /trafico/surcos/diagrama` | leer `trafico.surco` | Los trenes que circulan un día (`fecha`; sin ella, hoy), con la versión que rige, por `linea`, en páginas |
| `GET /trafico/surcos/:id` | leer `trafico.surco` | Uno, con su `linea`, todas sus versiones y, si se corrigió el tipo del tren, su `historial` |
| `POST /trafico/surcos/:id/versiones` | escribir `trafico.surco` | Otra versión, con la última que se vio en `version`: el horario entero o `circula: false` |
| `POST /trafico/surcos/:id/descarte` | escribir `trafico.surco` | Descarta la última versión de pasajeros sin su acto: `{ version, motivo }` |
| `POST /trafico/surcos/:id/aprobacion` | escribir `trafico.surco` | El acto que aprueba un horario de pasajeros: `{ version, acto, fechaDelActo, acuerdoConElPrestador }` |

Las siete de la toma de posesión, las seis de las circulaciones, con la de los desfases, las cinco de las correcciones y las siete de los surcos se montan solo con el puerto `tomaDePosesion`.

Separación de funciones (contrato 5.2.1 inc. 7 y 5.2.2 inc. 2): el alta, la edición y la comunicación a la AC exigen además, en el caso de uso, que el usuario sea el concesionario dueño de la decisión (`exigirConcesionario` en `aplicacion/comun.ts`, después de `exigir`): rol `concesionario`, sin `subcontratista` ni `operador` sumados, y de la misma empresa que la decisión. Un operador o un subcontratista que ve la decisión, aun en su propia empresa, un usuario que suma alguno de esos roles al de concesionario y un concesionario de otra empresa con la decisión en su alcance reciben 403; fuera de su alcance sigue siendo 404. En el alta, el alcance y el rol se controlan antes que el cuerpo (`preValidation` con `exigirPermisoDeAlta`): quien no puede registrar recibe 404 o 403, nunca un 400 o un 422.

## Datos

- Todo registro del esquema rechaza `DELETE` y `TRUNCATE` en la base (`trafico.rechazar_borrado()`, migración `0001-inalterabilidad.sql`): los registros del sistema de tráfico se conservan todo el plazo (técnico 9.2.5). REQ-TRA-002 no pide una fecha de conservación propia, así que las tablas no llevan `conservar_hasta`.
- Cada tabla lleva `empresa_id` y, decisiones y avisos, `linea`, con índice (contrato 7.2.10.2); ninguna lleva ramal: la decisión es de la línea entera. La base rechaza el cambio de `empresa_id` de una decisión (`trafico.empresa_inmutable()`) y cualquier `UPDATE` de una comunicación o un aviso (`trafico.rechazar_cambio()`).
- La migración `0003-avisos-de-lo-vencido-y-sin-decision.sql` admite el aviso sin decisión (`decision_id` nulo) y el de lo vencido (`umbral_dias` nulo y `avisado_el`), y pasa la unicidad de la decisión a la línea. Los avisos anteriores quedan como estaban, con `falta` nulo; un umbral que ya avisaron no se repite.
- `pedidos_de_toma_de_posesion` y `tomas_de_posesion` (migración `0004-toma-de-posesion-por-linea.sql`) llevan empresa y línea, sin ramal. La base exige que la hora sea del día argentino del acta, que un pedido nazca pendiente y termine una vez, que lo confirme otra persona, y que lo que rige sea idéntico a su pedido confirmado y suba una versión por vez. `crm_app` tiene `select`, `insert` y `update` sobre las dos.
- `circulaciones` y `transiciones_de_circulacion` (migración `0005-circulaciones.sql`) llevan empresa, empresa del operador, línea y ramal, con índice, y solo se agregan: `crm_app` tiene `select` e `insert`, y la base rechaza `UPDATE`, `DELETE` y `TRUNCATE`. La base exige la máquina de estados, que cada paso salga del anterior, que un operador no informe los del control de tráfico y que una persona no cancele sin motivo.
- La migración `0006-desfases-y-tren-unico.sql` suma `desfase_segundos`, generada, y exige que un número de tren nuevo no tenga espacios en los bordes; los que ya estaban quedan como vinieron.
- La migración `0007-cambios-de-lado-y-salida-al-segundo.sql` suma a los pedidos los cuatro números y `acepta_propias_antes`, que exige motivo, y a las circulaciones, que una salida nueva no tenga fracción de segundo. No reescribe ninguna fila.
- La migración `0008-correccion-de-la-hora-de-un-paso.sql` suma `pedidos_de_correccion_de_hora`, con empresa, empresa del operador, línea y ramal, con índice y atados a los de su paso; la vista `pasos_de_circulacion`; y la huella en los pedidos de la toma. La base exige que la corrección nazca pendiente, sobre la hora que vale de un paso ya informado y con la versión que sigue, y que la confirme otra persona. Lo pedido no cambia, se responde una vez y no se borra. `crm_app` tiene `select`, `insert` y `update` sobre la tabla, y `select` sobre la vista. No toca ninguna fila.
- La migración `0009-surcos.sql` suma `surcos`, `versiones_de_surco`, `puntos_de_surco` y `aprobaciones_de_surco`, con empresa, empresa del operador y línea, con índice; el ramal va en cada punto y, en la versión, la lista de los del recorrido. Las cuatro solo se agregan: `crm_app` tiene `select` e `insert`, y la base rechaza `UPDATE`, `DELETE` y `TRUNCATE`. La base exige que un surco nazca con su versión y una versión con su recorrido completo, que cada versión siga a la anterior, y que ella y su acto se registren antes de su vigencia. REQ-TRA-005 no pide una fecha de conservación propia. La vista `vigencias_de_surco` da los días en que rige cada versión.
- La migración `0010-corregir-un-surco.sql` suma `surcos.reemplaza_a`, `descartes_de_surco` y `motivos_de_correccion_de_surco`, con el mismo alcance e índices, que solo se agregan (`select` e `insert`). La unicidad del tren pasa a dos índices: uno solo sin `reemplaza_a` por tren, y cada surco reemplazado una sola vez. La base exige además que se reemplace el del mismo tren con otro tipo, que el reemplazado no cambie, que los días no se pisen, que no se apruebe una descartada ni se descarte una aprobada, que «sin acto a tiempo» no vaya antes de la vigencia, que el que reemplaza a uno de pasajeros lleve su motivo, y que la hora de registro sea la suya, con cinco minutos de tolerancia. No reescribe ni borra ninguna fila.
- `crm_app` tiene `select`, `insert` y `update` sobre decisiones, y `select` e `insert` sobre comunicaciones y avisos.

## Textos escritos a mano en la auditoría y en los eventos

T1-503; REQ-PLA-003 y REQ-PLA-011; Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6. La auditoría no se corrige ni se borra y sale entera en la exportación final, también en la pedida sin los datos reservados. El módulo le escribe los textos libres de la tabla, y uno solo aparte, reservado, que está al final. Los de la tabla quedan **en claro**, porque ninguno está para nombrar a una persona, y la ayuda del campo en OpenAPI pide no escribir nombres ni datos de personas:

| Campo | Qué es | Auditoría | Eventos |
| --- | --- | --- | --- |
| `fundamento` | Licencias, certificaciones y adecuaciones que respaldan la decisión (contrato 5.2.1 inc. 7 y 7.7.2) | Alta y edición, en `antes` y `despues` | `trafico.decision-del-sistema-registrada` y `-actualizada` |
| `sistema` | Nombre del sistema de tráfico (contrato 7.7.2) | Alta, edición y comunicación a la AC | Los dos anteriores y `trafico.sistema-comunicado-a-la-ac` |
| `referencia` | Número de la nota o del expediente con que se comunicó a la AC (contrato 5.2.2 inc. 2) | Comunicación a la AC, y las comunicaciones ya hechas en cada edición | `trafico.sistema-comunicado-a-la-ac` |
| `respaldo` | El documento que dice la hora de la toma de posesión (contrato 5.5.2) | Carga, confirmación y descarte | Los tres de la toma de posesión |
| `motivo` | Por qué se cambia la hora que rige, o por qué se acepta que hechos propios pasen a BCyL. Lo leen todos los que ven los trenes de la línea, también el subcontratista y la CNRT; un operador, no | Carga, confirmación y descarte | Los tres de la toma de posesión |
| `motivoDelDescarte` | Por qué se descarta una hora sin confirmar. Lo leen los mismos que el `motivo` | Descarte | `trafico.toma-de-posesion-descartada` |
| `motivo` de una transición | Por qué se cancela una circulación, o una aclaración de otro paso | La transición, en `despues` | Ninguno: se lee por la ruta. Queda en claro también en la columna y en la exportación |
| `motivo` y `respaldo` de una corrección de hora | Por qué se corrige la hora de un paso, y el documento que dice la buena. Los leen todos los que ven el tren, también el subcontratista y la CNRT; un operador, no | Pedido, confirmación y descarte | Ninguno: se leen por la ruta |
| `motivoDelDescarte` de una corrección de hora | Por qué se descarta. Lo leen los mismos | Descarte | Ninguno |
| `acto` y `acuerdoConElPrestador` de un surco | El acto que aprueba un horario de pasajeros y el documento del acuerdo, por su tipo y número. Un operador y un subcontratista no los leen | La aprobación, en `despues`, y después en el `antes` de la versión siguiente | Ninguno: se leen por la ruta |

**Reservado (T2-118):** `motivoDeLaCorreccion`, por qué se corrigió el tipo de un tren. Lo escribe quien corrige el error de otro y puede nombrarlo. Va a `motivos_de_correccion_de_surco`, con la columna `motivo` marcada `reservado`, así que no sale en la exportación sin los datos reservados. La auditoría y el evento llevan su id (`motivoDeLaCorreccionId`, `mcs_…`). Por la ruta lo lee solo la concesionaria: el rol `concesionario` de esa empresa, sin otro sumado. Los demás ven el id y `texto: null`.


- El resto son ids, listas cerradas, fechas, versiones y, de la constancia, su clave, su tipo, su tamaño y su huella. El contenido de la constancia, que puede nombrar a quien la firma, está solo en el almacén. Quien registra figura con el id de su usuario, sin el nombre.
- El `motivo` que mande el STC no pasó por la ayuda del campo, porque no lo escribe una persona en una ruta de este sistema. Antes de conectar ese canal, T2-12 decide si va reservado.
- Los avisos del reloj no llevan ningún texto escrito a mano.
- La ayuda es un pedido, no un control: un nombre escrito en uno de esos campos no se detecta y queda en la auditoría.
- Un campo de texto nuevo se clasifica antes de sumarlo. Lo que suele nombrar a una persona, y lo dudoso, va a una tabla reservada del módulo y la auditoría lleva su id. `src/http/textosDeLaAuditoria.test.ts` (y `tomaDePosesion.test.ts`, `circulaciones.test.ts`, `correcciones.test.ts` y `surcos.test.ts`, para sus rutas) falla si un cuerpo suma un texto libre que no está en su lista.

## Eventos que publica

Cada evento se publica con `publicar(trx, { tipo, version, datos })` de `@crm/eventos`, dentro de la transacción del caso de uso. Los tipos de TypeScript están en `src/contratos.ts` (`EVENTOS_DE_TRAFICO`). Un suscriptor de otro módulo valida los datos con su propio esquema y tolera campos de más (ADR 0009 §3); un cambio incompatible sube la versión y convive con la anterior hasta que todos los suscriptores migran.

Ningún evento tiene un campo para datos personales ni lleva el contenido de la constancia: va su huella. `fundamento`, `sistema` y `referencia` los escribe una persona y salen en claro (sección anterior). Las fechas van como `AAAA-MM-DD`.

### Campos comunes

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `empresaId` | string | Empresa dueña del registro (autorización por recurso, contrato 7.2.10.2) |
| `linea` | string | Línea (`belgrano`, `san-martin` o `urquiza`) |
| `decisionId` | string | Id de la decisión de la línea (`dst_…`) |

### `trafico.decision-del-sistema-registrada` · versión 1

Lo publica el alta de la transición de una línea (REQ-TRA-002). Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `firmaDelContrato` | string | Desde acá corren los 120 días |
| `tomaDePosesion` | string | Desde acá rige el sistema comunicado |
| `decision` | `mantener_bcyl` \| `sistema_alternativo` \| null | `null` mientras la línea no decidió |
| `decididaEl` | string \| null | Fecha de la decisión |
| `sistema` | string \| null | Nombre del sistema; obligatorio para el alternativo |
| `fundamento` | string \| null | Licencias, certificaciones y adecuaciones |
| `comunicacionVigente` | boolean | La AC conoce la decisión y el sistema actuales |

Reservados: ninguno.

### `trafico.decision-del-sistema-actualizada` · versión 1

Lo publica cada edición de la decisión. Datos: los mismos de `trafico.decision-del-sistema-registrada`, ya con el cambio, más `cambios` (string[]: los campos que cambiaron) y `version` (number: la versión de la decisión después del cambio).

Reservados: ninguno.

### `trafico.sistema-comunicado-a-la-ac` · versión 1

Lo publica cada comunicación a la AC (REQ-TRA-002; contrato 5.2.2 inc. 2). Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `comunicacionId` | string | Id de la comunicación (`cst_…`) |
| `decision` | `mantener_bcyl` \| `sistema_alternativo` | Lo que se comunicó |
| `sistema` | string \| null | El sistema que se comunicó |
| `comunicadaEl` | string | Fecha de la nota |
| `referencia` | string | Número de la nota o del expediente |
| `huella` | string | SHA-256 de la constancia (REQ-PLA-008) |

Reservados: ninguno.

### `trafico.comunicacion-del-sistema-pendiente` · versión 2

Lo publica la tarea `trafico.avisos-de-comunicacion` cuando una línea sin comunicación vigente llega a 30 o 7 días de un hito y, vencido el hito, una vez por día hábil (REQ-TRA-002). Lo usan las notificaciones. La versión 2 (T1-388) suma `falta` y admite `decisionId` y `umbralDias` nulos; la versión 1 ya no se publica (no tenía suscriptores). Datos: los campos comunes, con `decisionId` nulo si la línea no tiene nada cargado, más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `avisoId` | string | Id del aviso (`avt_…`) |
| `hito` | `dia-120` \| `toma-de-posesion` | Qué vence |
| `falta` | `decision` \| `comunicacion` | Si falta tomar la decisión o solo comunicarla |
| `umbralDias` | number \| null | 30 o 7; `null` si el hito ya venció |
| `venceEl` | string | Último día para comunicar por este hito |
| `restanteDias` | number | Días civiles que faltan al emitir el aviso; negativo si el hito ya venció |

Reservados: ninguno.

### `trafico.toma-de-posesion-cargada` · versión 1

Lo publica la carga de la hora de la toma de posesión de una línea, o de su cambio, todavía sin confirmar (REQ-TRA-001; contrato 5.5.2). Datos: `empresaId`, `linea` y:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `pedidoId` | string | Id de la hora cargada (`ptp_…`) |
| `version` | number | La versión que deja si se confirma; 1 la primera vez |
| `fechaDelActa` | string | La del Acta de TdP que confirmó la red |
| `referenciaDelActa` | string | La de esa acta |
| `tomaDePosesion` | string | El instante, en la hora oficial argentina (`2027-03-01T10:30:00-03:00`) |
| `respaldo` | string | El documento que respalda la hora |
| `motivo` | string \| null | Por qué se cambia la que rige |
| `cambianDeLado` | `{ de, a, trenes, hechos }`[] \| null | Cuántos trenes y hechos pasan a `propia` y a `bcyl`, y desde qué lado (`pendiente`, `propia` o `bcyl`); `null` en un pedido anterior a T2-102. Son de toda la línea: un operador no los puede ver (contrato 7.2.10.2) |
| `aceptaPropiasAntes` | boolean | Quien la pidió aceptó que hechos ya propios pasen a BCyL |

Este evento y los dos siguientes llevan los números de toda la línea, la aceptación y los motivos. Hoy no los recibe nadie: ningún módulo está suscripto y no están declarados externos, así que no salen por webhook (T1-550). Si alguno se declara externo, no puede llegarle a un operador (contrato 7.2.10.2).

Reservados: ninguno.

### `trafico.toma-de-posesion-fijada` · versión 1

Lo publica la confirmación de otra persona: desde acá rige (REQ-TRA-001). Datos: los de `trafico.toma-de-posesion-cargada`, más `tomaDePosesionId` (string: `tdp_…`, el mismo en todos los cambios de la línea) y `anterior` (string \| null: el instante que regía; `null` la primera vez).

Reservados: ninguno.

### `trafico.toma-de-posesion-descartada` · versión 1

Lo publica el descarte de una hora sin confirmar (REQ-TRA-001). Datos: los de `trafico.toma-de-posesion-cargada`, más `motivoDelDescarte` (string).

Reservados: ninguno.

### `trafico.circulacion.transicion` · versión 1

Lo publica cada paso de una circulación, también su programación (REQ-TRA-004). Datos: `empresaId`, `linea` y:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `circulacionId` | string | Id de la circulación (`cir_…`) |
| `transicionId` | string | Id del paso (`trc_…`) |
| `operadorEmpresaId` | string | La empresa que corre el tren |
| `ramal` | string | El ramal de donde sale |
| `tren` | string | Su número o su clave |
| `salidaProgramada` | string | El instante, en la hora oficial argentina, como los otros |
| `orden` | number | 1 la programación; cada paso suma uno |
| `desde` | string \| null | El estado anterior; `null` en la programación |
| `hacia` | string | El estado al que pasó |
| `fuente` | `stc` \| `operador` \| `cct` \| `carga_manual` | Por dónde llegó |
| `horaDelHecho` | string | Cuándo pasó, según quien informa |
| `horaDeRecepcion` | string | Cuándo se cargó |
| `pertenencia` | `propia` \| `bcyl` \| `pendiente` \| null | De quién es el hecho al publicarlo; `null` en la programación |

Si después se fija o se cambia la hora de la línea, el evento no se vuelve a publicar: quien lo necesite compara `horaDelHecho` con la `tomaDePosesion` de `trafico.toma-de-posesion-fijada`. De quién es la circulación sale del evento con `orden` 2, no del de `horaDelHecho` más temprana. Si la hora se corrige, el evento tampoco se repite: vale la `horaCorregida` del último `trafico.correccion-de-hora-confirmada` de ese `transicionId`. El motivo no va: se lee por la ruta.

Reservados: ninguno.

### `trafico.correccion-de-hora-pedida` · versión 1

Lo publica el pedido de corregir la hora de un paso ya informado (REQ-TRA-001; contrato 5.5.2). Todavía no cambia nada. Datos: `empresaId`, `linea` y:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `pedidoId` | string | Id de la corrección (`pch_…`) |
| `circulacionId` | string | Id de la circulación (`cir_…`) |
| `transicionId` | string | El paso, el mismo id de `trafico.circulacion.transicion` |
| `operadorEmpresaId` | string | La empresa que corre el tren |
| `ramal`, `tren` | string | Los de la circulación |
| `orden`, `hacia` | number, string | Los del paso; el orden 2 es el primer hecho |
| `version` | number | 1 la primera corrección del paso; vale la confirmada de mayor versión |
| `horaDelHecho` | string | La original, que no cambia |
| `horaAnterior` | string | La que valía al pedirla |
| `horaCorregida` | string | La buena |
| `cambioDeLado` | `{ de, a, cambiaElHecho, cambiaElTren }` | De quién era el hecho y de quién pasa a ser: `propia`, `bcyl` o `pendiente` |

**Este evento y los dos siguientes pueden llegarle al operador que corre ese tren (`operadorEmpresaId`), y a ningún otro** (contrato 7.2.10.2). Hablan de un solo tren y no llevan el motivo, el respaldo ni quién la pidió, que se leen por la ruta. Hoy no los recibe nadie: ningún módulo está suscripto y no están declarados externos, así que no salen por webhook (T1-550). Quien los declare externos tiene que filtrarlos por `operadorEmpresaId`.

Reservados: ninguno.

### `trafico.correccion-de-hora-confirmada` · versión 1

Lo publica la confirmación de otra persona: desde acá vale la hora corregida (REQ-TRA-001). Datos: los de `trafico.correccion-de-hora-pedida`.

Reservados: ninguno.

### `trafico.correccion-de-hora-descartada` · versión 1

Lo publica el descarte de una corrección sin confirmar (REQ-TRA-001). Datos: los de `trafico.correccion-de-hora-pedida`.

Reservados: ninguno.

### `trafico.surco.versionado` · versión 1

Lo publican el alta de un surco y cada versión nueva (REQ-TRA-005). Datos: `empresaId`, `linea` y:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `surcoId`, `versionId` | string | Ids del surco (`sur_…`) y de la versión (`vsu_…`) |
| `operadorEmpresaId` | string | La empresa que corre el tren |
| `ramales` | string[] | Los del recorrido; si deja de circular, los de la versión anterior |
| `tren`, `tipo` | string | El número y el tipo: `carga`, `pasajeros`, `servicio`, `zorra` o `maquinaria` |
| `version` | number | 1 la primera; entre las que valen, rige la de mayor número que ya empezó |
| `vigenteDesde` | string | Día argentino, siempre posterior al de la publicación |
| `circula` | boolean | `false`: desde ese día el tren deja de circular, y `dias` y `recorrido` van vacíos |
| `dias` | number[] | 1 lunes a 7 domingo, por el día en que sale |
| `recorrido` | `{ ramal, km, hora, salida }[]` | Del origen al destino; las horas, `HH:MM`, con `+1` si son del día siguiente al de la salida |
| `faltaAprobacion` | boolean | De pasajeros: la versión no vale hasta el evento siguiente |
| `reemplazaA` | string | Solo en el alta que corrige el tipo de un tren: el id del surco anterior |
| `motivoDeLaCorreccionId` | string \| null | Solo con `reemplazaA`: el id del motivo escrito, nunca el texto; `null` si no se escribió |

**Este evento y los dos siguientes pueden llegarle a la empresa que corre ese tren (`operadorEmpresaId`), y a ningún otro operador** (contrato 7.2.10.2). No llevan textos escritos ni personas. Hoy no los recibe nadie: ningún módulo está suscripto y no están declarados externos.

Reservados: ninguno.

### `trafico.surco.aprobado` · versión 1

Lo publica el registro del acto que aprueba un horario de pasajeros (REQ-TRA-005): desde acá esa versión vale. Datos: los de `trafico.surco.versionado`, sin `dias`, `recorrido` ni `faltaAprobacion`. El acto y el acuerdo se leen por la ruta.

Reservados: ninguno.

### `trafico.surco.descartado` · versión 1

Lo publica el descarte de una versión de pasajeros sin su acto (REQ-TRA-005): esa versión no rigió ni va a regir. Datos: los de `trafico.surco.aprobado` y `motivo`, de la lista cerrada. Un tren corregido con otro tipo se publica como un surco nuevo, con `trafico.surco.versionado` y su `reemplazaA`.

Reservados: ninguno.
