---
id: T2-05
titulo: Tráfico: circulaciones con una máquina de estados única y sus fuentes
etapa: 2
modulo: modulos/trafico
estado: hecha
depende: [T1-388, T2-87]
requisitos: [REQ-TRA-004, REQ-TRA-036, REQ-TRA-001]
requiere_humano: false
---

## Objetivo

La base del sistema de tráfico: cada circulación sigue la misma máquina de estados en las tres líneas, cada transición guarda su fuente, y nada anterior a la toma de posesión queda como propio.

## Criterio de aceptación

- **La toma de posesión de cada línea ya está** ([T2-87](T2-87-trafico-prioridad-alta-toma-de-posesion-por-linea.md)). Cada circulación mira solo esa fila, nunca el acta. Se compara la hora **del hecho**, no la de carga.
- **Entre la toma y la confirmación del acta ya circulan trenes** (técnico 9.1.3). Lo que llega antes de fijar la hora, del STC o a mano, se guarda «pendiente de la toma de posesión», con la hora del hecho y la de carga: no se rechaza ni se pierde. Al fijarla pasa a propia si el hecho es posterior. «Programada» se admite antes del acta; las transiciones reales no valen como propias hasta entonces. Con test de cada caso.
- Cambiar la hora de la toma da 409 si alguna circulación propia queda antes del instante nuevo (test).
- Guarda las dos horas de cada dato externo, la de origen y la de recepción, desde su primera migración. La marca de desfase y el listado son de [T2-88](T2-88-trafico-hora-oficial-y-desfases.md).
- El evento del STC todavía no está definido: el caso de uso recibe el canal como parámetro interno, y el contrato lo fijan T2-12 y T2-13.
- Las rutas nuevas se montan solo si el plugin recibe el puerto de la toma de posesión, y no se toca `apps/api`. Cada colección con escrituras por id tiene su GET por id con `linea`.
- Toda circulación sigue la máquina de estados programada, alistada, lista para partir, con AUV, en marcha, arribada, cerrada o cancelada, definida como función pura en `src/dominio/`; una transición no permitida se rechaza con el motivo (test REQ-TRA-004).
- Cada transición guarda quién, cuándo y desde qué fuente (STC, operador, CCT, carga manual), se audita y publica `trafico.circulacion.transicion` documentado en `SPEC.md` (test REQ-TRA-004).
- La fuente de cada transición se deriva del canal autenticado (suscriptor de eventos del STC, ruta del operador, carga manual del CCT), nunca del cuerpo: un cuerpo que declara otra fuente no la cambia (test REQ-TRA-004). La ruta de carga manual (CCT) exige el rol `concesionario`: un operador o un subcontratista recibe 403 (test). Un usuario con rol `operador` en `usuario.roles` solo informa sobre circulaciones cuyo `operador_empresa_id` es su empresa, por cualquier ruta (test con dos operadores).
- Las transiciones a «con AUV», «en marcha», «cerrada» y «cancelada» solo llegan del STC o de un controlador de tráfico designado; como el registro de designaciones llega en T2-13, acá el caso de uso exige el rol `concesionario` y T2-13 agrega la designación vigente. Un operador que las pide recibe 403 (test REQ-TRA-004).
- Toda hora se toma del reloj inyectable y se muestra en la hora oficial argentina.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** las transiciones a «con AUV», «en marcha», «cerrada» y «cancelada» que no llegan del STC exigen, en el caso de uso, el rol `concesionario` en `usuario.roles` (T2-13 agrega la designación vigente de controlador de tráfico); son acciones únicas de la concesión, así que un subcontratista también recibe 403; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador con la línea en su alcance recibe 403 (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-TRA-004 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-TRA-036 en `Estado: en-curso`, con el test de las dos horas guardadas: lo pasa a `hecho` T2-88.
- Deja REQ-TRA-001 en `Estado: en-curso`: lo pasa a `hecho` T2-28.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 9.1.1 a 9.1.3 y 9.2; contrato 4.1.1 inc. 21, 5.3.1 inc. 3 y 7.1.1

## Notas

- Partida en tres por la sesión de revisión, 2026-12-30: la toma de posesión es [T2-87](T2-87-trafico-prioridad-alta-toma-de-posesion-por-linea.md) y la hora oficial, [T2-88](T2-88-trafico-hora-oficial-y-desfases.md). Los primeros seis criterios mandan sobre los demás.
- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): la fuente de la transición sale del canal autenticado, las transiciones con AUV, en marcha, cerrada y cancelada y la TdP exigen `concesionario` (T2-13 suma la designación) y se agrega la separación de funciones, para que el operador no declare fuentes ni estados que no le tocan.
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): la ruta de carga manual (CCT) exige el rol `concesionario` (403 al operador y al subcontratista) y un usuario con rol `operador` solo informa sobre sus circulaciones por cualquier ruta.
- **Hecha (2026-12-30, corrida autónoma).** La concesionaria programa el tren y cada paso siguiente llega por un canal: el STC, la ruta del operador o la carga manual del CCT. El canal es la fuente. Migración `0005-circulaciones.sql`, reglas en `src/dominio/circulaciones.ts`, casos de uso en `src/aplicacion/circulaciones.ts`, rutas en `src/http/circulaciones.ts`.
  - Una colección, `/trafico/circulaciones`, con un recurso, `trafico.circulacion`: `GET`, `POST`, `GET /:id`, `POST /:id/informes-del-operador` y `POST /:id/transiciones` (carga manual).
  - Evento `trafico.circulacion.transicion`, versión 1, también al programar.
  - Las dos tablas solo se agregan: `crm_app` no puede cambiarlas ni borrarlas. El estado es el de la última transición.
- **«Pendiente», «propia» y «BCyL» se calculan al leer; no se guardan.** Se guardan la hora del hecho y la de carga, y se comparan con la fila de la línea en `tomas_de_posesion`. Al fijar o cambiar la hora, lo ya cargado se resuelve solo, sin reescribir ni auditar fila por fila. Por eso la pertenencia no va a la auditoría; el evento lleva la del momento en que se publica.
- **De quién es el tren sale de su primer hecho, por orden** (`orden` 2, el primer paso después de programar), y no de la hora más temprana. Lo encontró una lectura aparte: un operador que informaba la llegada con una fecha vieja pasaba a BCyL un tren propio, y no se podía corregir. Ahora una hora corrida afecta solo a su paso, por los tres canales y en el listado. Un tren que ya operaba antes de la toma sigue siendo de BCyL. No hay filtro por pertenencia, ni trigger o vista que la calcule. El evento lleva la del hecho, no la del tren: quien necesite la del tren usa el de `orden` 2 (`SPEC.md`).
- **El 409 al cambiar la hora** mira el primer hecho de cada tren y todo otro paso propio, menos uno con una hora anterior a las de todos los pasos previos de su tren. Sin esa salvedad, una sola hora corrida trababa el cambio para siempre. Se compara con todos los pasos previos y no solo con el primero: así, si la corrida es la del primero, los demás frenan igual (test con una hora vieja y otra adelantada). Se controla al cargar el cambio y otra vez al confirmarlo. Las transiciones y el cambio toman el mismo candado por línea; hay un test de dos transacciones a la vez en cada orden.
- **Agregado, acordado con la sesión de revisión:** una hora de la toma de posesión posterior al reloj da 422 al cargarla (antes se podía cargar y confirmar). Al confirmar no hace falta mirarlo: se confirma después de cargarla, y la base exige `toma_de_posesion <= cargado_en`. Los dos tests, por ruta y en la base, se vieron en rojo antes del cambio.
- **Decisiones tomadas, por lo conservador** («Interpretación: validar con el asesor» en la segunda):
  - Programar no es un hecho de la operación: no es propio ni de BCyL, y no frena un cambio de la hora.
  - Un tren que ya operaba antes de la toma de posesión no cuenta como propio, aunque cada hecho posterior sí lo sea.
  - Un operador ve e informa solo los trenes de su empresa, aunque tenga otras en su alcance: 404. Se autoriza por `operador_empresa_id`, como en acceso.
  - Un tren en marcha no se cancela: arriba, aunque sea antes de su destino. Una persona dice por qué cancela; el STC puede no darlo.
  - Son cuatro fuentes y tres canales: `cct` queda para la programación, que se hace en este sistema, y `carga_manual` para lo que el CCT carga de algo que ya pasó.
  - Una hora del hecho corrida, también en el futuro o anterior a la del paso previo, se guarda como vino: la marca es de T2-88.
- **Textos libres:** hay uno, `motivo` de la transición. Va en claro en la columna, en la auditoría y en la exportación, con la ayuda que pide no nombrar personas (regla de T1-503 y decisión del 2026-12-25). No va en el evento. La columna decía `reservado` y la contradecía; se corrigieron el comentario de la migración 0005 y `SPEC.md`. No hay observaciones.
- **Para T2-88 y para la sesión de revisión: la hora corrida del primer hecho.** Si la informa mal un operador, el tren entero queda del lado que dice esa hora, y no se puede corregir. No se rechaza ni se pierde: la respuesta y el listado muestran `primerHecho`, con su fuente y sus dos horas. Queda por decidir:
  - T2-88: que la marca de desfase se vea también en `primerHecho`, porque ahí cambia de quién es el tren.
  - Sesión de revisión: si hace falta una corrección con dos personas y motivo.
  - Esa hora, o la de otro paso que no contradiga a los previos, todavía puede trabar un cambio de la hora de la toma si cae entre la que rige y la nueva. Y con un tren de solo dos pasos, si la corrida es la del primero y quedó más tarde, el segundo no frena. Con la hora sola no se distingue cuál está mal.
- **Para T2-88, los datos:** las dos horas están en `transiciones_de_circulacion.hora_del_hecho` y `hora_de_recepcion`, con milisegundos (las respuestas las muestran al segundo). La diferencia sale de restarlas, también en lo ya guardado. La programación (`fuente = 'cct'`) no es un dato externo: se excluye.
- **T2-89 y T2-90 van después de esta tarea.** La migración 0005 agrega `la_toma_ya_paso`, que valida también las filas que ya existan. Hoy la tabla está vacía porque sus rutas no se montan; con una hora futura ya cargada, la migración fallaría.
- **Para T2-89:** entra una colección más, `/trafico/circulaciones` con `trafico.circulacion`, y las rutas son 18. El puerto es el mismo de T2-87; no pide nada nuevo.
- **Para T2-90:** la hora de la toma de posesión tiene que haber pasado según el reloj del montaje: con una futura, la carga da 422. El operador de la demostración tiene que ser de la empresa que va en `operadorEmpresaId`.
- **Para T2-12 y T2-13:**
  - El STC entra por `transicionarCirculacion(trx, { reloj }, { tipo: "stc" }, id, { estado, horaDelHecho, motivo? })`, con la `trx` del suscriptor en READ COMMITTED. No necesita el puerto, así que anda en el worker.
  - Pide el id de la circulación: cómo se llega a él desde el evento lo decide quien fija el contrato. El caso de uso no guarda `evento.id`: la idempotencia es del suscriptor, y un evento repetido da 409 `transicion-no-permitida`.
  - **Para T2-12:** el motivo que mande el STC no pasó por la ayuda que pide no nombrar personas. Antes de conectar el canal hay que decidir si va reservado; hoy quedaría en claro en la auditoría, que no se corrige.
  - Un paso que falta también da 409: hay que decidir qué hace el suscriptor si el STC informa «en marcha» sin los anteriores. El candado de la línea va antes que la auditoría.
  - T2-13 suma la designación en `autorizarElCanal`, para los estados de `esDelControlDeTrafico`. Una AUV anulada sin reemplazo hoy no vuelve el tren a «lista para partir».
- **Qué queda sin cubrir:** las rutas no se montan hasta T2-89 y no hay pantalla. No se controla que el ramal y el operador existan: no hay puerto para eso, y el recorrido es de T2-09. Sin T2-12 y T2-13 nada llega solo del STC.
- **Asserts existentes que cambiaron:**
  - `src/http/tomaDePosesion.test.ts`: `cargadoEn` y `confirmadaEn` exigían `2027-01-15T13:00:00.000Z` y ahora exigen `2027-03-02T18:00:00.000Z`. El reloj de ese archivo era anterior al acta del 1 de marzo, y una hora futura ya no se carga. Los demás no se tocaron.
  - `src/http/plugin.test.ts`: las rutas con el puerto eran 13 y ahora son 18; se agregó la lista de las cinco nuevas. La lista sin el puerto es la misma.
  - De los tests de esta misma tarea, dos cambiaron con la corrección: en `src/db/circulaciones.test.ts` el comentario de `motivo` tenía que empezar con `reservado: ` y ahora con `en claro: `; en `src/http/circulaciones.test.ts` cambió solo un título, que decía que el motivo es reservado.
- **Verificación, con Node 24:** lint, tipos, límites y trazabilidad en verde; `modulos/trafico`, `apps/api` y `apps/worker` en verde (1097 tests, 200 de tráfico), los dos últimos sin tocarlos. Los tests del agregado se vieron en rojo antes. Los de la corrección (de quién es el tren, `primerHecho`, la hora corrida que trababa el cambio y el comentario de `motivo`), también, salvo los dos de la hora corrida en el primer paso, que cuidan que el arreglo no afloje el 409. Los primeros de las circulaciones, no: se escribieron después del código. Para ver que sirven se rompieron a propósito quince reglas, de a una, y cada una hizo fallar un test. La corrida completa queda para el CI. `/delta4c-dev:revision` no se pudo correr: no estaba disponible en esta sesión.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** El sistema ya puede llevar cada tren, desde que se programa hasta que se cierra, con los mismos pasos en las tres líneas. Cada paso guarda quién lo informó, cuándo pasó, cuándo se cargó y por dónde llegó. Lo que pasó antes de la toma de posesión de la línea queda como de BCyL, y el tren es de quien era su primer paso; una hora mal informada en otro paso no lo cambia de dueño. Lo que llega antes de que se fije esa hora queda pendiente y se resuelve solo al fijarla. La hora de la toma de posesión ya no se puede cargar por adelantado, ni correr más tarde que un hecho propio ya registrado, salvo que la hora de ese hecho contradiga a todos los pasos previos de su tren. Todavía no se usa: las rutas se conectan en otra tarea. Cambiaron tres valores en tests existentes: dos por la fecha del reloj de prueba y uno por la cantidad de rutas.
- **Por qué es sensible:** Es el registro del que sale qué circulaciones son responsabilidad del concesionario y cuáles de BCyL (contrato 5.5.2). La base no deja corregir ni borrar lo cargado.
- **Qué mirar:** Un tren que ya operaba antes de la toma de posesión y llega después no cuenta como propio, pero cada hecho posterior sí. ¿Está bien? Solo la concesionaria y el sistema de señales informan «con AUV», «en marcha», «cerrada» y «cancelada»; el operador, el resto. ¿Alcanza hasta que haya controladores designados? Si el primer paso lo informa un operador con la hora mal, el tren entero queda del lado equivocado: se ve en la respuesta, pero no se corrige. ¿Hace falta una corrección entre dos personas antes de usarlo? El motivo de una cancelación queda a la vista en la auditoría. Interpretación: validar con el asesor.
- **Si está mal:** De quién es cada hecho se calcula al leer: si cambia el criterio, se cambia el código y no hay que corregir datos. Un paso mal cargado no se borra ni se corrige: hoy solo se puede cancelar el tren, y solo si todavía no salió.
