---
id: T1-451
titulo: Sucesos: emitir, enviar y validar el parte y el registro desde la pantalla
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-72]
requisitos: [REQ-SUC-014, REQ-SUC-018]
requiere_humano: true
---

## Objetivo

[T1-72](T1-72-sucesos-parte-y-registro-envio.md) emite el parte diario y el registro semestral y guarda la constancia de su envío a la CNRT, pero solo por la API. Las pantallas todavía no lo hacen.

## Criterio de aceptación

- Desde la pantalla del parte y la del registro, el concesionario emite el documento con su fecha de corte, lo baja y registra el envío con hora, canal, destinatario, constancia y acuse.
- Antes de registrar el envío, la pantalla muestra qué causas y medidas salieron «[reservado]» y pide confirmar que se leyeron todas: el filtro no reconoce todos los casos (Ley 25.326).
- Se ve el estado de la remisión del período: pendiente, vencida, cumplida o a validar. Quien puede validar un envío fuera de término lo aprueba o rechaza ahí; quien lo registró, no.
- Las acciones se muestran solo a quien las puede hacer, y los errores de la API se leen en la pantalla sin perder lo cargado.
- Estados de carga, vacío y error, accesibilidad y e2e. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Técnico 8.4; contrato 24; anexo IV 5.5; REQ-SUC-014 y REQ-SUC-018.

## Notas

- **Sensible:** presentaciones ante la autoridad y datos personales. Prioridad media.
- Propuesta en [T1-72](T1-72-sucesos-parte-y-registro-envio.md) (PR #454), 2026-12-24.

### Plan e implementación (2026-12-25)

El panel «Remisión a la CNRT» de las dos pantallas pasa a ser `RemisionALaCnrt.tsx`, con sus formularios en `FormulariosDeRemision.tsx` y la lógica pura en `remision.ts`. Usa las rutas que ya existían, con tres campos más de solo lectura: `veTodasLasEmpresas` en la lista de documentos, `puedeValidar` en cada envío y `seRemite` en el parte; sin migración ni ADR.

- **Línea:** el documento es de una línea. Con todas a la vista, se elige en el panel y el botón de emitir la nombra.
- **Emitir y bajar:** la fecha de corte arranca en la hora del servidor. Si ese corte ya estaba emitido, se dice.
- **Registrar el envío:** hora argentina, canal, destinatario, constancia y archivo del acuse opcional. En el registro con sucesos se lista qué salió «[reservado]» y una casilla obligatoria confirma la lectura de todas las causas y medidas, también si ninguna salió reservada. Confirma solo la lectura: si un texto identifica a una persona, se dice aparte que no se mande y, si ya se mandó, que el envío se registre igual. El parte no la pide, porque no lleva causas ni medidas.
- **Decidir y anular:** según la API, `rechazoAnteriorId` se manda al validar y `validacionId` al anular (la indicación de la tarea ponía el segundo en la validación). Se ven el rechazo anterior y la causa de la anulación («Sin dato» en las viejas).
- **Errores:** el motivo de la API se lee en el formulario, junto al campo si es de uno, sin borrar lo cargado. Con un 409, un 404, un 5xx o sin respuesta se vuelve a leer y se dice si se pudo. De un 5xx que la API explica se muestra el título y no el detalle, que puede nombrar la clave de un archivo; con el 500 genérico o sin respuesta se dice que no se sabe si se guardó.
- **Sin ningún documento emitido:** la lista de la API dice con `veTodasLasEmpresas` si el alcance del usuario tiene todas las empresas y todos los ramales; sale solo de ese alcance y no dice si hay documentos que no ve. A quien ve todas, la pantalla le dice Pendiente o Vencida. A los demás, el vencimiento con su norma y que con su alcance no se ven los documentos, sin afirmar el estado y sin «Emitir», que la API les rechazaría.
- **Quién decide sobre la hora:** el envío trae `puedeValidar`, que calcula la misma función que autoriza la validación (`exigirQuienValida`). La pantalla ofrece «Aprobar o rechazar la hora» solo con eso; a los demás les dice quién decide. No dice quién registró el envío a quien no lo ve: a la CNRT le llega siempre `false`.
- **Antes de la toma de posesión:** el parte trae `seRemite`, con la regla de la emisión y de la alerta (`seRemiteElParte`). Si es falso, la pantalla dice a todos que no hay nada que remitir, sin estado, plazo ni «Emitir». El día de la TdP se remite. La TdP es una sola para la concesión y obligatoria en la configuración: no hay líneas con otra fecha ni sin fecha. El registro no lleva el campo porque el semestre 1 empieza ese día y no hay uno anterior que elegir ni que emitir.
- **OpenAPI:** el 403 de validar dice que tampoco puede quien registró el envío rechazado.
- **Corregido de paso:** el registro semestral mostraba el error de una relectura fallida en lugar de los datos que ya tenía, y eso habría borrado el formulario abierto.

### Sin cumplir o sin probar

- **No se puede corregir el texto que identifica a una persona.** En el registro solo salen causas de informes firmados, que no cambian (técnico 8.3.4), y ninguna ruta cambia la descripción de una medida. La pantalla pide no mandar ese registro y dice que no se corrige desde el sistema, pero no qué hacer: el pliego no lo dice. Hay una salida, leída en el código y no probada: si esa persona participó de verdad en el suceso, cargarla y emitir otro registro con otra fecha de corte, porque el filtro usa las personas cargadas al emitir. Hoy se carga solo por la API. Cargar a alguien que no participó dejaría un dato falso que no se puede borrar (Ley 25.326, art. 4). Marcar a mano una causa o una medida para que salga «[reservado]» queda para otra tarea, antes del primer registro real.
- **Quien no ve todas las empresas o todos los ramales no ve el estado de la remisión.** Es lo que decidió T1-72: el documento lleva los sucesos de todas. La pantalla se lo dice.
- **Ver un período pide la lista y después un GET por documento** (hasta 50), porque la lista no trae los envíos. Queda anotado, sin arreglar.
- **La confirmación de lectura no queda guardada:** la API no la recibe. Guardarla pide una migración.
- Los e2e usan una API de prueba en el navegador, sin la real ni un lector de pantalla.
- **Revisión:** tres revisores en contexto limpio (código, seguridad y UI) sobre `f870a3e`, sin hallazgos críticos ni altos. Se corrigió, con tests:
  - Sin documentos a la vista no se decía «Vencida» ni «Pendiente» a nadie; la segunda revisión lo cambió (abajo).
  - Una remisión pendiente pasa a «Vencida» si el plazo vence con la página abierta, según la hora del servidor.
  - El motivo de un 5xx de la API se lee, también al bajar el PDF y el acuse.
  - Si se guardó y no se pudo volver a leer, se dice, con un botón para actualizar.
  - La advertencia de leer antes de mandar se muestra solo a quien presenta; la CNRT ve qué salió «[reservado]».
  - Con los ramales limitados, o si falla la lectura, se siguen viendo el vencimiento y su norma.
  - La región de lo que quedó hecho existe para el lector de pantalla también vacía.
- **Segunda revisión** (independiente, de la PR #505, sobre `012ecaa`): cuatro hallazgos medios, corregidos con tests:
  - Sin conexión, el formulario decía que había actualizado lo que se ve. Ahora lo dice solo si llegó una lectura nueva.
  - Una relectura de fondo fallida, después de un guardado bien releído, mostraba «no pudimos actualizar lo que se ve». El aviso queda atado a la lectura de ese guardado y se va con la siguiente que sale bien.
  - Al cerrar un formulario cuya acción ya no corresponde, el foco se perdía. Pasa al envío, o a la nota si es el de emitir; y si el botón de actualizar se va con el foco puesto, a lo que quedó hecho.
  - Sin documentos, quien ve todas las empresas no leía el estado, y a quien no las ve se le ofrecía «Emitir». Se agregó `veTodasLasEmpresas` a la respuesta de la lista.
- **Tercera revisión** (independiente, de la PR #505, sobre `7501d08`): cuatro hallazgos medios y uno bajo, corregidos con tests:
  - Un día anterior a la toma de posesión figuraba «Vencida» y con «Emitir», también para la CNRT.
  - «Aprobar o rechazar la hora» se le ofrecía a cualquier concesionario de la empresa, aunque no fuera Jefe de UP.
  - La casilla del envío exigía afirmar que ningún texto identifica a una persona: quien ya lo había mandado no podía registrarlo sin declarar algo falso.
  - A 320 px «Emitir otro registro con otra fecha de corte» se salía y daba scroll horizontal (WCAG 1.4.10).
  - El aviso de que se guardó sin poder releer decía «abajo» de algo que también está arriba.
- **Cuarta revisión** (independiente, sobre `2591ce9`): un hallazgo medio, corregido. La pantalla mandaba corregir la causa o la medida, y ninguna de las dos se puede corregir. El test que fijaba esa frase, nuevo de esta PR, exige ahora la que dice que no se corrigen.
- **Quinta revisión** (la sesión de revisión, sobre `5ecfde7`): dos arreglos. El e2e del Jefe de UP usaba horas que la API no puede dar: ahora el parte se emite, se manda en plazo y se carga ya vencido. El mensaje de un corte anterior al fin del período salía en UTC: ahora dice el primer minuto que vale, en hora argentina, con test por ruta.

### Verificación

Por separado y con código de salida 0: `pnpm lint`, `pnpm -r --workspace-concurrency=1 typecheck`, `pnpm limites`, `pnpm trazabilidad`, Vitest sobre `modulos/sucesos` con la base real (115 archivos, 2000 tests) y, tras el último retoque de textos, otra vez sobre sus pantallas y `apps/web` (51 archivos, 730 tests), y los e2e de sucesos a 375 y 1280 px (30 tests, con axe en los dos temas en los nuevos). La corrida completa del repositorio queda para el CI.

Tras corregir la revisión, con código de salida 0: `pnpm lint`, los tipos, `pnpm limites`, `pnpm trazabilidad`, Vitest sobre las pantallas de sucesos y `apps/web` (51 archivos, 738 tests) y los e2e `remision-a-la-cnrt` y `sucesos` a 375 y 1280 px (30 tests). Los tests de componentes de esos arreglos se vieron en rojo antes, salvo los del 500 genérico y el 504, que cuidan que siga diciendo que no se sabe si se guardó.

Tras la segunda revisión, con código de salida 0: `pnpm lint`, los tipos, `pnpm limites`, `pnpm trazabilidad`, Vitest sobre los tests de los documentos a la CNRT con la base real (10 archivos, 135 tests) y sobre las pantallas de sucesos y `apps/web` (51 archivos, 746 tests), y el e2e `remision-a-la-cnrt` a 375 y 1280 px (12 tests). Los tests de los cuatro arreglos se vieron en rojo antes. La corrida completa queda para el CI.

Los tests de la primera versión se escribieron junto con el código y se vieron en rojo después, quitando una por una quince condiciones (cada una hizo fallar al menos un test). El navegador mostró además que el panel se desbordaba a 1280 px, corregido.

Tras la tercera revisión y con `desarrollo` integrado, con código de salida 0: `pnpm lint`, los tipos, `pnpm limites`, `pnpm trazabilidad`, Vitest sobre los tests de sucesos que tocan el parte, el registro y los documentos a la CNRT, con la base real, más las pantallas de sucesos y `apps/web` (96 archivos, 1491 tests), y el e2e `remision-a-la-cnrt` a 375 y 1280 px, que en el móvil mide también el scroll horizontal a 320 px (12 tests). Los tests de los cinco arreglos se vieron en rojo antes; el de 320 px, con 328 de ancho. El test del listado de documentos ahora pide 200 y no 50: con más de 50 del mismo período dependía del orden de los ids. La corrida completa queda para el CI.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** desde las pantallas del parte diario y del registro semestral se emite el documento para la CNRT, se baja, se registra su envío, se aprueba o rechaza la hora de uno cargado tarde y se anula. La lista de documentos de la API dice además si quien pregunta ve todas las empresas; quien no, ve el vencimiento pero no el estado ni «Emitir». Cada envío dice si quien pregunta puede decidir sobre su hora, y solo a esa persona se le ofrece; el parte dice si ese día se remite, y antes de la toma de posesión la pantalla dice que no hay nada que remitir. De los tests de antes de la PR cambió un assert, en `src/web/ParteDiario.test.tsx`: el del parte de ayer exigía el texto «El envío con constancia todavía no se registra acá» y ahora exige «Estado: Pendiente» y «No hay ningún parte emitido de Belgrano». En `src/web/RegistroSemestral.test.tsx` el test del reloj exige lo mismo que antes y ahora espera a que lleguen los documentos. En `src/web/informes.test.ts` y `ParteDiario.test.tsx` los datos de ejemplo suman `seRemite`, sin cambiar lo que exigen.
- **Por qué es sensible:** lo que se carga acá decide si una presentación ante la autoridad figura cumplida, y el registro lleva textos que pueden nombrar a una persona (Ley 25.326).
- **Qué mirar:** ¿alcanza con que la persona marque que leyó todas las causas y medidas, sin que quede guardado quién lo confirmó? ¿Y qué tiene que hacer si un texto identifica a una persona, dado que las causas de un informe firmado y las medidas no se corrigen desde el sistema? Hoy la pantalla le dice eso y que no lo mande. La única salida es cargar a esa persona en el suceso, por la API y solo si participó de verdad, y emitir otro registro con otra fecha de corte.
- **Si está mal:** los textos y quién ve cada acción se cambian en `modulos/sucesos/src/web/`, sin migración; los tres campos nuevos se sacan de la API sin tocar datos; guardar la confirmación pide una migración y un cambio en la API. Un documento emitido no se borra, y un envío mal registrado se anula, pero queda en el historial.
