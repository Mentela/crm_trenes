---
id: T2-09
titulo: Tráfico: surcos, diagramas y horarios versionados contra las velocidades vigentes de la red
etapa: 2
modulo: modulos/trafico
estado: hecha
depende: [T2-01, T2-05, T1-638]
requisitos: [REQ-TRA-005]
requiere_humano: false
---

## Objetivo

Planificar los surcos de cada operador con su recorrido por ramal y km y su horario, validados contra las velocidades vigentes de la red (T2-01), con versiones consultables a una fecha.

## Criterio de aceptación

- Cada surco tiene operador, tipo de tren (carga, pasajeros, servicio, zorra o maquinaria), origen, destino, recorrido por ramal y km, hora en cada punto y vigencia (test REQ-TRA-005).
- Un surco que no respeta las velocidades vigentes de los tramos (`velocidadesDeTramo`, permanentes y precauciones del contrato de T2-01) se rechaza con el tramo que lo impide (test REQ-TRA-005). Se recorre todo el trayecto con la velocidad vigente: donde falta el dato es «sin dato», nunca el valor de al lado (test).
- Un horario de pasajeros no entra en vigencia sin el acto de aprobación registrado; cada cambio crea una versión y la consulta a una fecha devuelve el diagrama que regía (test REQ-TRA-005).
- Publica `trafico.surco.versionado` documentado en `SPEC.md`.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** crear o versionar un surco, un diagrama o un horario y registrar su acto de aprobación exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador o un subcontratista con la línea en su alcance recibe 403 (test) y lee solo sus surcos, que guardan la empresa del operador en `operador_empresa_id` (nunca del cuerpo).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Primera tarea del módulo que usa `ConsultasDeRed`: la fábrica del plugin (y la de `src/worker.ts` si un suscriptor lo usa) lo recibe como propiedad opcional de sus dependencias, así `apps/*` sigue compilando; un caso de uso que lo necesita y no lo recibió falla con un error claro (test). Lo inyecta T2-48 en `apps/api` y T2-49 en `apps/worker`. Los tests del módulo usan una implementación en memoria de la interfaz.
- Pasa REQ-TRA-005 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 3.1, 9.1 y 9.2; contrato 7.1

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada el 2026-12-30 por [T2-99](T2-99-plan-ajustar-las-tareas-por-el-adr-0025.md): es la primera de tráfico que usa la velocidad de la vía, así que espera a [T1-638](T1-638-red-ferroviaria-prioridad-alta-la-ficha-y-el-tramo-dan-una-sola-via-en-el-km-donde-cambia.md). Los surcos usan `velocidadesDeTramo`, no la ficha ni `tramo`.
- Ajustada el 2026-12-30 por [T2-107](T2-107-plan-seguimientos-de-las-pr-642-a-649.md): suma qué hacer donde falta la velocidad (revisión de la PR #647).
- **Hecha (2026-12-31, corrida autónoma).** Migración `0009-surcos.sql`, reglas en `src/dominio/surcos.ts` y `src/dominio/recorrido.ts`, casos de uso en `src/aplicacion/surcos.ts`, rutas en `src/http/surcos.ts` y tests en `src/http/surcos.test.ts`, `src/db/surcos.test.ts` y `src/dominio/recorrido.test.ts`. REQ-TRA-005 pasa a `Estado: hecho`: hay un test de cada parte de su criterio de aceptación.
  - Un surco es un tren de un operador en una línea, y cada cambio es una versión nueva. El fin de la vigencia no se guarda: sale de las demás versiones, así no quedan huecos ni superposiciones. Una versión y su acto de aprobación se registran antes de que empiece su primer día, y lo exige también la base: lo que regía un día que ya empezó no cambia.
  - El diagrama de un día es `GET /trafico/surcos/diagrama?fecha=…`: los trenes que circulan ese día con la versión que rige.
  - La velocidad se mide pedazo por pedazo, con las precauciones, y toda la red se lee en una sola foto de la base.
- **Para [T2-89](T2-89-api-conectar-la-toma-de-posesion-de-trafico.md): hay una colección nueva.** `/trafico/surcos`, con el recurso `trafico.surco` en sus seis rutas (listado, alta, `/diagrama`, detalle, `/:id/versiones` y `/:id/aprobacion`). Se monta con el puerto `tomaDePosesion`, como las otras, porque de ahí sale cuál es la concesionaria. El alta lleva la `linea` en el cuerpo y el detalle la responde. `apps/api` no se tocó.
- **Para T2-48:** la fábrica del plugin recibe `consultasDeRed`, opcional. Sin ella, crear, versionar y aprobar responden 503 `red-sin-conexion` (test) y leer funciona. En el worker no hace falta: ningún suscriptor la usa.
- **Decisiones tomadas, por lo conservador** («Interpretación: validar con el asesor» en las seis primeras):
  - Donde la red no tiene la velocidad, el surco se rechaza y dice qué km son. La concesionaria lo puede aceptar expresamente (`aceptaKmSinVelocidad`): sin eso no se podría planificar nada hasta tener toda la red cargada. Los km aceptados quedan a la vista y en la auditoría.
  - En doble vía vale la menor de las dos velocidades, porque el surco no dice por cuál va; si falta la de una, es «sin dato».
  - Por una precaución B no se planifica pasar. Una precaución sin fecha de fin cuenta, aunque pueda levantarse antes.
  - Se mide con la red del primer día que circula el tren y con cada cambio posterior que la red ya tiene cargado. Si el cambio se carga después de guardar el surco, no se vuelve a medir ni avisa: eso pide otra tarea.
  - El horario de pasajeros pide, además del acto, el documento del acuerdo con el prestador, porque el reglamento nombra los dos. Dejar de circular también se aprueba.
  - Los días son los de la semana, sin distinguir feriados.
  - No hay versiones para hoy ni para atrás: un tren para el mismo día se programa como circulación.
  - Un subcontratista ve solo los surcos de los trenes que corre su empresa, como el operador: lo pide el criterio de aceptación. En las circulaciones ve todas las de su alcance (T2-05). Sobre el surco de otro recibe 404; sobre el suyo, y en el alta, 403.
  - Quien está limitado a unos ramales ve solo las versiones que no salen de ellos.
  - Un cuerpo con un km o un `circula` nulo da 422: Fastify los convertiría en 0 y en «no circula».
- **No se controla:** que el operador exista, la carga por eje (T2-21), que dos ramales se toquen donde el tren pasa de uno a otro, ni los cruces entre surcos (T2-10 y T2-11). Un surco es de una sola línea.
- **Los eventos** `trafico.surco.versionado` y `trafico.surco.aprobado` (este no lo pedía la tarea: sin él, quien escucha no sabría cuándo vale un horario de pasajeros) no llevan textos escritos ni personas, y no están declarados externos.
- **Assert existente que cambió,** solo por lo que se agrega: `src/http/plugin.test.ts` exigía 24 rutas; ahora 30, y las seis nuevas con su permiso exacto.
- **Verificación, con Node 24:** lint, límites, trazabilidad y tipos (tráfico, API, worker y datos de prueba) en verde; `modulos/trafico` entero (333 tests) y `apps/api` con `apps/worker` (1012 tests) en verde.
  - Los tests de las rutas se escribieron primero y fallaron los 27, porque las tablas no existían. Después se rompió el código de a una cosa: sacar el candado, la comparación de la versión, el alcance de los ramales nuevos, los textos al operador, la menor velocidad en doble vía, «sin dato» si falta la de una vía, el día en que pasa la medianoche, el primer día que circula o la exigencia del acto hicieron fallar, cada una, al menos un test.
  - Los tests usan una red en memoria, como pide la tarea: con la red real se prueba al conectarla (T2-48). La corrida completa queda para el CI. `/delta4c-dev:revision` no se corrió.
- **Correcciones de la revisión de la PR #662 (2026-12-31).** Cada una con su test, visto en rojo antes:
  - Una baja de velocidad, una precaución o un cambio de tramo que la red **ya tiene cargado** con fecha posterior rechaza el surco, y el 422 dice desde qué día no cumple. Vale para el alta, la versión y la aprobación, y para el tren que pasa la medianoche. No se tocó red-ferroviaria: los cambios se buscan con `velocidadesDeTramo` y `tramo`.
  - **Límite de eso:** el puerto contesta cómo está un día y no lista sus cambios. Algo que ya tiene cargados su principio y su fin y cae entero después de los primeros 31 días puede no verse. Para cubrirlo, la red tendría que dar sus cambios de un tramo entre dos fechas: es otra tarea.
  - Se probó además contra la implementación real de la red, con un test que no quedó en la PR (tráfico no puede importarla): rechazó la baja y el corrimiento con fecha posterior, y tardó menos de un segundo por ramal.
  - Las lecturas calculan la vigencia solo de las versiones que devuelven. Con 12.000 versiones, el detalle de un surco leía 520.133 filas y ahora 1.623 (`EXPLAIN` sin recorrer tablas enteras). El test cuenta filas leídas, no tiempo.
  - `sinAprobar=true` mira la última versión real: a quien está limitado a unos ramales ya no le muestra como pendiente una reemplazada.
  - Aprobar una versión con otra posterior da 409 `version-reemplazada`, que dice cuál es la última y qué hacer.
  - El alta con `circula: false` y el año 0000 en el diagrama y en la fecha del acto dan 422. También una `vigenteDesde` posterior a 2999-12-31, que es hasta donde se mira la red.
  - **Test de esta misma PR que cambió:** en `src/http/surcos.test.ts`, «vale la velocidad del primer día que circula, no la de hoy ni la del día en que se carga» exigía 201 para un surco que circula jueves y viernes en 20 min, con la vía a 60 km/h el jueves y a 30 desde el viernes. Ahora ese mismo surco exige 422 «Desde el 2027-04-16», y se llama «se mide desde el primer día que circula…». Lo demás que exigía sigue igual. La red en memoria ahora da las precauciones por día y la vigencia del tramo, como la real.
  - **Verificación, con Node 24 y `desarrollo` unido:** lint, límites, trazabilidad y tipos (tráfico, API y worker) en verde; `modulos/trafico` entero (343 tests) y `apps/api` con `apps/worker` (1044 tests) en verde. La corrida completa queda para el CI.
- **Segunda corrección de la revisión de la PR #662 (2026-12-31).** Dos hallazgos, cada uno con sus tests, vistos en rojo antes:
  - **Un tramo del medio dado de baja con fecha posterior no se veía** si ningún punto del recorrido caía en él: la red cierra el tramo, pero su velocidad sigue sin fin. Ahora se mira la vigencia de cada tramo que el recorrido atraviesa, y cada uno de los primeros 31 días se compara con el anterior. Sin la aceptación da 422 `km-sin-velocidad`, con el día y los km; con ella, los km quedan a la vista.
  - **Consultas a la red,** con tres tramos: 32 lecturas de velocidad, como antes, y 3 de tramo en lugar de 6, porque el que ya se leyó no se vuelve a preguntar. Si aparece una baja más allá del mes, se suman dos de velocidad. Medido con la red real: unos 0,3 s por alta.
  - **Una precaución de la tarde ya no rechaza al tren de la mañana,** tampoco una B. No cuenta la que empieza cuando el tren ya llegó al segundo punto y termina antes de que vuelva a salir del primero, el próximo día que circula. La que sigue rigiendo en esa próxima pasada, o no tiene fin, sigue contando. Vale también para el tren que pasa la medianoche.
  - **La red en memoria** ahora tiene los tramos y las velocidades por separado (antes eran el mismo objeto y terminaban juntos). Se comparó con `crearConsultasDeRed`, contra PostgreSQL, en cuatro casos (sin baja, con baja dentro y fuera del mes, y con baja y nueva afectación), en ocho fechas: contestaron igual. Con esa red real, el alta pasó de crearse sin aviso a rechazarse. Ese test no quedó en el repo, porque tráfico no puede importar la implementación de la red: queda para T2-48.
  - En los tests existentes cambió cómo se carga esa red; ningún assert cambió.
  - **Lo que sigue sin verse:** un tramo, una velocidad o una precaución que ya tiene cargados su principio y su fin y cae entero después de los primeros 31 días, entre dos tiempos sin nada cargado en esos km. Y lo que se carga en la red después de guardar el surco.
  - **Verificación, con Node 24 y `desarrollo` unido:** lint, límites, trazabilidad y tipos (tráfico, API y worker) en verde; `modulos/trafico` entero (351 tests) y `apps/api` con `apps/worker` (1078 tests) en verde. La corrida completa queda para el CI.
- **Tercera corrección de la revisión de la PR #662 (2026-12-31).** Seis puntos; los tests de los cuatro primeros se vieron en rojo antes, por ruta y en el dominio:
  - **Doble vía con la velocidad de una sola cargada:** al aceptar los km sin velocidad se perdía la conocida. Ahora la menor que se conoce es el tope, los km siguen «sin-dato» y el 422 nombra esa velocidad.
  - **Precaución A en km que no son de ningún tramo:** ahora cuenta, como en los km sin dato, y el 422 nombra el boletín. Si cae sobre un salto de progresivas pide unos minutos de más; está en el SPEC.
  - **Medianoche:** entre dos puntos seguidos que la cruzan, cada km vale con la menor de las velocidades y precauciones de todos los días en que el tren está ahí, también si pasa más de una medianoche. Antes se medía el recorrido entero con cada día por separado, y se aceptaban 70 min donde hacen falta 120. Los tramos que existen uno solo de los días siguen siendo km sin velocidad. Además, **un punto tiene que ser de la red el día en que el tren está ahí:** antes alcanzaba con que lo fuera cualquiera de los dos días, y se aceptaba un destino que dejaba de ser de la concesión antes de que el tren llegara.
  - **`%00` en un id** daba 500 en las tres rutas por id (`GET`, `/versiones` y `/aprobacion`) y en el `despuesDe` del listado y del diagrama. Ahora se controla la forma antes de consultar la base y se contesta lo mismo que ante un id que no existe.
  - **El tiempo que falta en segundos:** el test nuevo rechaza un tramo al que le faltan 30 s, y otro al que le falta 1 s. Con la tolerancia cambiada a 59 s falla.
  - **«Si está mal»** decía que siempre alcanza con cargar otra versión: no vale para un tipo de tren equivocado. Queda para T2-118.
  - **Cálculo aparte:** `src/dominio/recorridoDeReferencia.test.ts` compara 400 recorridos al azar, con semillas fijas, contra una cuenta metro a metro que no usa el código del módulo: si se acepta o no, los minutos que pide, los km sin velocidad y los puntos fuera de la red. También hace andar un tren a la máxima de cada instante y controla que ningún horario aceptado llegue antes. Se probó además con otras 60 semillas (6.000 recorridos), que no quedan en el repo, sin diferencias.
  - **Mutaciones:** tapar la velocidad conocida, ignorar la precaución sin tramo, medir solo el primer día o solo el último, mirar las precauciones de un solo día, mirar el punto un solo día, tomar la mayor y sacar cada control del id hicieron fallar, cada una, al menos un test.
  - **Test de esta misma PR que cambió:** en `src/dominio/recorrido.test.ts`, «donde falta la velocidad es «sin dato», nunca la del tramo de al lado ni la de la otra vía» aceptaba 19 min y rechazaba 18, con 0 segundos para los 10 km en que se conoce la de una sola vía. Ahora acepta 29 y rechaza 28. Los km sin velocidad que exige son los mismos. Ningún assert que ya estaba en `desarrollo` cambió.
  - **Verificación, con Node 24 y `desarrollo` unido:** lint, límites, trazabilidad y tipos (tráfico, API y worker) en verde; `modulos/trafico` entero (365 tests) y `apps/api` con `apps/worker` (1087 tests) en verde. La corrida completa queda para el CI.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** La concesionaria ahora puede planificar los trenes: quién corre cada uno, de qué tipo es, por dónde va, a qué hora pasa por cada punto y desde qué día. Cada cambio queda como una versión nueva y se puede consultar qué diagrama regía un día. El sistema rechaza un horario más rápido que lo que permite la vía y dice qué tramo lo impide. También mira los cambios que la vía ya tiene cargados para más adelante, incluida la baja de un tramo por el que el tren pasa sin parar, y dice desde qué día no cumple. Una precaución que empieza cuando el tren ya pasó y termina antes de que vuelva a pasar no lo frena. Si de un tramo no se sabe la velocidad, también lo rechaza, salvo que la concesionaria lo acepte expresamente; esos km quedan a la vista, y lo que sí se sabe de ellos (la velocidad de la otra vía o una precaución) igual pone el límite. Si el tren pasa la medianoche entre dos puntos, en cada km vale la menor velocidad de los dos días. Un horario de pasajeros no rige hasta que se registra el acto que lo aprueba. Un operador ve solo sus trenes y no puede cambiar nada. Todavía no se usa: las rutas se conectan en otra tarea. Cambió un control en un test existente, solo por las rutas nuevas.
- **Por qué es sensible:** De la velocidad y del horario planificados depende la seguridad de la circulación, y el horario de pasajeros necesita la aprobación de la autoridad concedente. La base suma tablas con sus permisos y el control de que nada se borra.
- **Qué mirar:** ¿Está bien que la concesionaria pueda aceptar un surco con km sin velocidad cargada, o tiene que esperar el dato? Una baja de velocidad o una precaución que se carga después de guardar el surco no lo vuelve a medir ni avisa. Tampoco se ve siempre una precaución, una velocidad o un tramo que ya está cargado con principio y fin y cae entero después del primer mes. Si la vía ya tiene una baja con fecha, no se puede cargar un horario que sirve solo hasta ese día: ¿está bien? ¿Hace falta el documento del acuerdo con el prestador además del acto, y también para que un tren de pasajeros deje de circular? Lo registra una sola persona de la concesionaria, sin adjuntar el documento. Los días no distinguen feriados. Interpretación: validar con el asesor.
- **Si está mal:** Nada se borra ni se reescribe. Un horario, un recorrido, unos días o una vigencia equivocados se corrigen con otra versión, que rige desde el día siguiente o después. Lo que ya rigió queda como estaba. **Un tipo de tren equivocado hoy no se puede corregir:** no cambia con otra versión, y el número del tren queda tomado para ese operador en esa línea. Esa corrección va en una tarea aparte, T2-118, antes de conectar las rutas. Ningún otro módulo usa todavía los surcos.
