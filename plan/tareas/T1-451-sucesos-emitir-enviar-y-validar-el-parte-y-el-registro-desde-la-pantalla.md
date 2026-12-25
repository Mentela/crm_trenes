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

El panel «Remisión a la CNRT» de las dos pantallas pasa a ser `RemisionALaCnrt.tsx`, con sus formularios en `FormulariosDeRemision.tsx` y la lógica pura en `remision.ts`. Usa las rutas que ya existían, con un campo más en la lista de documentos (`veTodasLasEmpresas`); sin migración ni ADR.

- **Línea:** el documento es de una línea. Con todas a la vista, se elige en el panel y el botón de emitir la nombra.
- **Emitir y bajar:** la fecha de corte arranca en la hora del servidor. Si ese corte ya estaba emitido, se dice.
- **Registrar el envío:** hora argentina, canal, destinatario, constancia y archivo del acuse opcional. En el registro con sucesos se lista qué salió «[reservado]» y una casilla obligatoria confirma la lectura de todas las causas y medidas, también si ninguna salió reservada. El parte no la pide, porque no lleva causas ni medidas.
- **Decidir y anular:** según la API, `rechazoAnteriorId` se manda al validar y `validacionId` al anular (la indicación de la tarea ponía el segundo en la validación). Se ven el rechazo anterior y la causa de la anulación («Sin dato» en las viejas).
- **Errores:** el motivo de la API se lee en el formulario, junto al campo si es de uno, sin borrar lo cargado. Con un 409, un 404, un 5xx o sin respuesta se vuelve a leer y se dice si se pudo. De un 5xx que la API explica se muestra el título y no el detalle, que puede nombrar la clave de un archivo; con el 500 genérico o sin respuesta se dice que no se sabe si se guardó.
- **Sin ningún documento emitido:** la lista de la API dice con `veTodasLasEmpresas` si el alcance del usuario tiene todas las empresas y todos los ramales; sale solo de ese alcance y no dice si hay documentos que no ve. A quien ve todas, la pantalla le dice Pendiente o Vencida. A los demás, el vencimiento con su norma y que con su alcance no se ven los documentos, sin afirmar el estado y sin «Emitir», que la API les rechazaría.
- **OpenAPI:** el 403 de validar dice que tampoco puede quien registró el envío rechazado.
- **Corregido de paso:** el registro semestral mostraba el error de una relectura fallida en lugar de los datos que ya tenía, y eso habría borrado el formulario abierto.

### Sin cumplir o sin probar

- **La pantalla no sabe si alguien es Jefe de UP.** `UsuarioWeb` (`plataforma/ui`) no trae los cargos del login. «Aprobar o rechazar la hora» se le ofrece a cualquier concesionario de la empresa que no haya registrado ese envío ni el rechazado antes; si no tiene el cargo, la API lo rechaza y la pantalla muestra por qué. Para esconderlo hace falta otra tarea en `plataforma/ui`.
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

### Verificación

Por separado y con código de salida 0: `pnpm lint`, `pnpm -r --workspace-concurrency=1 typecheck`, `pnpm limites`, `pnpm trazabilidad`, Vitest sobre `modulos/sucesos` con la base real (115 archivos, 2000 tests) y, tras el último retoque de textos, otra vez sobre sus pantallas y `apps/web` (51 archivos, 730 tests), y los e2e de sucesos a 375 y 1280 px (30 tests, con axe en los dos temas en los nuevos). La corrida completa del repositorio queda para el CI.

Tras corregir la revisión, con código de salida 0: `pnpm lint`, los tipos, `pnpm limites`, `pnpm trazabilidad`, Vitest sobre las pantallas de sucesos y `apps/web` (51 archivos, 738 tests) y los e2e `remision-a-la-cnrt` y `sucesos` a 375 y 1280 px (30 tests). Los tests de componentes de esos arreglos se vieron en rojo antes, salvo los del 500 genérico y el 504, que cuidan que siga diciendo que no se sabe si se guardó.

Tras la segunda revisión, con código de salida 0: `pnpm lint`, los tipos, `pnpm limites`, `pnpm trazabilidad`, Vitest sobre los tests de los documentos a la CNRT con la base real (10 archivos, 135 tests) y sobre las pantallas de sucesos y `apps/web` (51 archivos, 746 tests), y el e2e `remision-a-la-cnrt` a 375 y 1280 px (12 tests). Los tests de los cuatro arreglos se vieron en rojo antes. La corrida completa queda para el CI.

Los tests de la primera versión se escribieron junto con el código y se vieron en rojo después, quitando una por una quince condiciones (cada una hizo fallar al menos un test). El navegador mostró además que el panel se desbordaba a 1280 px, corregido.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** desde las pantallas del parte diario y del registro semestral se emite el documento para la CNRT, se baja, se registra su envío, se aprueba o rechaza la hora de uno cargado tarde y se anula. La lista de documentos de la API dice además si quien pregunta ve todas las empresas; quien no, ve el vencimiento pero no el estado ni «Emitir». De los tests de antes de la PR cambió un assert, en `src/web/ParteDiario.test.tsx`: el del parte de ayer exigía el texto «El envío con constancia todavía no se registra acá» y ahora exige «Estado: Pendiente» y «No hay ningún parte emitido de Belgrano». En `src/web/RegistroSemestral.test.tsx` el test del reloj exige lo mismo que antes y ahora espera a que lleguen los documentos.
- **Por qué es sensible:** lo que se carga acá decide si una presentación ante la autoridad figura cumplida, y el registro lleva textos que pueden nombrar a una persona (Ley 25.326).
- **Qué mirar:** ¿alcanza con que la persona marque que leyó todas las causas y medidas, sin que quede guardado quién lo confirmó? ¿Y se acepta que el botón para aprobar la hora lo vea un concesionario que no es Jefe de UP, si al usarlo el sistema se lo rechaza?
- **Si está mal:** los textos y quién ve cada acción se cambian en `modulos/sucesos/src/web/`, sin migración; el campo nuevo de la lista se saca de la API sin tocar datos; guardar la confirmación pide una migración y un cambio en la API. Un documento emitido no se borra, y un envío mal registrado se anula, pero queda en el historial.
