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

El panel «Remisión a la CNRT» de las dos pantallas pasa a ser `RemisionALaCnrt.tsx`, con sus formularios en `FormulariosDeRemision.tsx` y la lógica pura en `remision.ts`. Usa las rutas que ya existían; sin migración ni ADR.

- **Línea:** el documento es de una línea. Con todas a la vista, se elige en el panel y el botón de emitir la nombra.
- **Emitir y bajar:** la fecha de corte arranca en la hora del servidor. Si ese corte ya estaba emitido, se dice.
- **Registrar el envío:** hora argentina, canal, destinatario, constancia y archivo del acuse opcional. En el registro con sucesos se lista qué salió «[reservado]» y una casilla obligatoria confirma la lectura de todas las causas y medidas, también si ninguna salió reservada. El parte no la pide, porque no lleva causas ni medidas.
- **Decidir y anular:** según la API, `rechazoAnteriorId` se manda al validar y `validacionId` al anular (la indicación de la tarea ponía el segundo en la validación). Se ven el rechazo anterior y la causa de la anulación («Sin dato» en las viejas).
- **Errores:** el motivo de la API se lee en el formulario, junto al campo si es de uno, sin borrar lo cargado. Con un 409, un 404 o sin respuesta se vuelve a leer y se dice si se pudo.
- **OpenAPI:** el 403 de validar dice que tampoco puede quien registró el envío rechazado.
- **Corregido de paso:** el registro semestral mostraba el error de una relectura fallida en lugar de los datos que ya tenía, y eso habría borrado el formulario abierto.

### Sin cumplir o sin probar

- **La pantalla no sabe si alguien es Jefe de UP.** `UsuarioWeb` (`plataforma/ui`) no trae los cargos del login. «Aprobar o rechazar la hora» se le ofrece a cualquier concesionario de la empresa que no haya registrado ese envío ni el rechazado antes; si no tiene el cargo, la API lo rechaza y la pantalla muestra por qué. Para esconderlo hace falta otra tarea en `plataforma/ui`.
- **Tampoco sabe si ve todas las empresas.** A quien no, la lista le llega vacía: la pantalla lo aclara, y el 403 de la emisión explica el alcance.
- **La confirmación de lectura no queda guardada:** la API no la recibe. Guardarla pide una migración.
- Los e2e usan una API de prueba en el navegador, sin la real ni un lector de pantalla.
- La revisión la hizo la misma sesión con los tres roles de `delta4c-dev` (código, seguridad y UI), porque no tenía cómo lanzar revisores aparte. Encontró un texto equivocado al anular cuando ya hubo un rechazo antes, corregido con su test.

### Verificación

Por separado y con código de salida 0: `pnpm lint`, `pnpm -r --workspace-concurrency=1 typecheck`, `pnpm limites`, `pnpm trazabilidad`, Vitest sobre `modulos/sucesos` con la base real (115 archivos, 2000 tests) y, tras el último retoque de textos, otra vez sobre sus pantallas y `apps/web` (51 archivos, 730 tests), y los e2e de sucesos a 375 y 1280 px (30 tests, con axe en los dos temas en los nuevos). La corrida completa del repositorio queda para el CI.

Los tests de esta tarea se escribieron junto con el código y se vieron en rojo después, quitando una por una quince condiciones (cada una hizo fallar al menos un test). El navegador mostró además que el panel se desbordaba a 1280 px, corregido.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** desde las pantallas del parte diario y del registro semestral se emite el documento para la CNRT, se baja, se registra su envío, se aprueba o rechaza la hora de uno cargado tarde y se anula. Cambiaron asserts en un archivo de tests, `src/web/ParteDiario.test.tsx`: el del parte de ayer exigía el texto «El envío con constancia todavía no se registra acá» y ahora exige «Estado: Pendiente» y que no hay ningún parte emitido. En `src/web/RegistroSemestral.test.tsx` el test del reloj exige lo mismo y ahora espera a que lleguen los documentos.
- **Por qué es sensible:** lo que se carga acá decide si una presentación ante la autoridad figura cumplida, y el registro lleva textos que pueden nombrar a una persona (Ley 25.326).
- **Qué mirar:** ¿alcanza con que la persona marque que leyó todas las causas y medidas, sin que quede guardado quién lo confirmó? ¿Y se acepta que el botón para aprobar la hora lo vea un concesionario que no es Jefe de UP, si al usarlo el sistema se lo rechaza?
- **Si está mal:** los textos y quién ve cada acción se cambian en `modulos/sucesos/src/web/`, sin migración; guardar la confirmación pide una migración y un cambio en la API. Un documento emitido no se borra, y un envío mal registrado se anula, pero queda en el historial.
