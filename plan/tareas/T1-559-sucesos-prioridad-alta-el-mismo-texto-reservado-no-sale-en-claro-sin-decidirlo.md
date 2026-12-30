---
id: T1-559
titulo: Sucesos: prioridad alta: el mismo texto reservado no sale en claro sin que nadie lo decida
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-494]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

Con [T1-494](T1-494-sucesos-prioridad-alta-reservar-a-mano-una-causa-o-una-medida-al-emitir.md) se reserva a mano una causa o una medida, pero cada marca vale para ese texto en ese lugar. Si otra medida u otra causa dice lo mismo, sale en claro y la CNRT lee el nombre, aunque la respuesta diga que el campo tiene algo reservado a mano. **Tiene que estar antes del primer envío real.**

## Criterio de aceptación

- **Texto repetido.** Si en el documento va a salir en claro un texto idéntico a uno reservado a mano, sea causa o medida y de cualquier suceso, la emisión responde 409 antes de emitir. El error dice el suceso y el id de cada copia, sin el texto.
- Se resuelve marcando también la copia, o dejándola con `enClaro` y motivo. Hoy `enClaro` responde 422 si ese texto no estaba reservado en ese lugar: en este caso se admite.
- Vale también para un corte posterior con una medida o una causa nueva que repite el texto, y al registrar el envío de un documento que ya lo lleva.
- El sistema no tapa la copia por su cuenta.
- **Otra empresa.** `reservasAnteriores` mira solo las reservas de la empresa que emite, y las rutas de lectura respetan las de cualquiera. La emisión y el envío usan la misma regla que la lectura. Test con un usuario de otra empresa.
- **Fundamento de la validación del envío.** Lo lee la CNRT: se rechaza si contiene entero un texto reservado a mano (`exigirFundamentoSinReservados`), sin repetirlo en el error.
- Tests por ruta, atendidos con `crm_app`, antes del código. En `reservasAMano.test.ts` hay asserts que fijan que la copia sale en claro: si alguno tiene que cambiar, es a más estricto, y la nota dice qué exigía y qué exige. `SPEC.md` y OpenAPI al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4, 9 y 10; REQ-SUC-014.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #567, 2026-12-28.

### Qué se hizo

- **Emisión.** Si el documento va a llevar en claro una causa o una medida que dice lo mismo que una reservada a mano, 409 `texto-repetido-sin-decidir`. En `errores`, el número del suceso y el id de cada copia, nunca el texto. No se guarda nada.
- **Qué va a salir en claro** lo dice la misma función que arma el documento: `datosDelRegistroEmitido` devuelve también lo que no tapó. No hay otra lista. Una copia que ya tapó el filtro de personas no se pregunta.
- **`enClaro` sobre una copia** se admite si dice lo mismo que un texto reservado, en este documento o en otro. Si no, sigue siendo 422. Lleva motivo y queda guardado y auditado como en T1-494. Sin migración ni cambio en los eventos.
- **Una sola regla entre empresas.** Emitir, registrar el envío y leer usan la misma función (`reservadasPor`): vale la última decisión de cada empresa y, si no coinciden, el texto queda reservado.
- **Envío.** El 409 `envio-con-textos-reservados` cuenta también las copias y dice cuáles lo son. Se confirma con `confirmaEnClaro` y su motivo, como antes; la auditoría nombra cada copia.
- **Fundamento de la validación.** 422 `datos-reservados` si contiene entero un texto que hoy está reservado a mano, de cualquier documento y empresa, sin repetirlo. Es lo último que se controla: sobre un envío ya validado, anulado o que no está a validar, el error es el mismo que con cualquier otro fundamento, y no sirve para probar textos.
- **Medidas iguales en un documento ya emitido.** El documento no guarda el id de sus medidas: se deduce por el texto y la hora de cumplimiento. Ahora nunca se nombran más de las que lleva (abajo).
- **A la vez.** El turno que se usaba es de un período, una línea y una empresa, y una reserva ahora vale para todos. Se agregó otro, único, que toman la emisión del registro, el envío del registro y la validación, siempre después del turno del período. El parte se emite y se envía sin esperarlo.

### Lo que había que resolver

| Punto | Cómo quedó |
| --- | --- |
| Qué documentos llevan causas o medidas | De los que se emiten para la CNRT, solo el registro semestral. El parte diario y el estado de situación no llevan textos escritos a mano. El expediente que se exporta las lleva solo si se piden los reservados, con el rol y un motivo, y ahí salen enteras: no cambió. Los textos de los avisos y del hecho relevante los redacta una persona y se comparan con las personas del suceso, no con lo reservado a mano: no cambió |
| Dónde se busca lo reservado | En las marcas del documento y en todo lo que sigue reservado, de cualquier suceso, línea, semestre y empresa. Lo más conservador que admite «de cualquier suceso» |
| Qué es idéntico | La regla de T1-494: la huella del texto exacto. Los espacios de los bordes ya se quitan al cargarlo. **Con otra mayúscula, un punto, un espacio doble o una tilde en otra forma de Unicode es otro texto y sale en claro, sin aviso.** El sistema no lo tapa ni lo avisa; hay un test que lo dice |
| Qué se compara en el fundamento | Por palabras, sin distinguir mayúsculas, acentos ni espacios: es la regla que esa función ya usaba para los nombres. No busca textos de menos de tres caracteres |
| Que nadie se entere de un suceso que no ve | El 409 nombra solo copias del documento, y solo emite quien ve todas las empresas y la línea entera. Si lo reservado está en otra línea, el error no dice dónde. Con menos alcance, el mismo 403 de siempre |
| Dos sucesos con el mismo número | En la copia, el de otra empresa sale con ella al lado, como en el documento |
| Un corte posterior | La copia que se dejó con `enClaro` no se vuelve a preguntar. Se vuelve a preguntar si después el texto se reserva en un lugar donde no lo estaba. El criterio no lo decía: se eligió lo más conservador |
| Una empresa lo deja en claro y otra lo mantiene reservado | Sigue reservado. El documento se puede emitir con `enClaro`, pero su envío se frena hasta que la otra también lo suelte, o hasta que se confirme que ya se mandó |
| Documentos emitidos antes de este cambio | No cambian. Al registrar su envío, 409 si llevan un texto reservado o una copia sin decidir, y se resuelve igual: mandar otro corte, o confirmar que ya se mandó. Los que ya tenían un envío se siguen viendo como estaban |
| Una medida cargada después de emitir, o mientras se emite, con el mismo texto y la misma hora que una del documento | Si ese documento dejó con `enClaro` todas las que lleva, no se mira. Si no, cuenta como posible: puede frenar el envío y se nombra junto con la otra, sin afirmar cuál era. Frenar de más se resuelve con otro corte o con `confirmaEnClaro` |
| Dos medidas iguales y no se sabe cuál lleva el documento | El envío se frena igual, alcanza con que una esté reservada o sin decidir. El 409 dice «lleva 1 de estas 2 medidas iguales» con los ids posibles. La auditoría guarda `lleva` y `entre` en lugar del `id`: no afirma cuál era |
| El reloj de la base no coincide con el de la aplicación | No importa: la hora de carga no se usa, ni para frenar ni para nombrar |

### Asserts existentes

En `src/dominio/reservasAMano.test.ts`, dos cambian, a más estricto:

| Qué se arma | Exigía | Exige |
| --- | --- | --- |
| Un documento emitido lleva en otro suceso los mismos textos que se reservaron | Que no se nombre nada | Que se nombren la causa y la medida de ese otro suceso |
| Un documento emitido tapó una medida y lleva otra del mismo suceso que dice lo mismo | Que no se nombre nada | Que se nombre la otra medida |

En `src/http/reservasAMano.test.ts` no cambió ningún assert. Cambió cómo se llega a algunos, porque lo que reserva una empresa ahora vale para todas:

- El corte viejo de otra empresa se emite antes de que alguien reserve.
- La reserva que entra mientras se arma otro corte: la otra empresa marca antes la causa que seguía reservada.
- «Vale la última decisión»: las otras dos empresas también dejan salir los textos.
- El corte que ya tenía un envío: se emite con la medida marcada y se reserva la causa.
- La reserva que entra mientras se registra el envío: el corte lleva tapado lo ya reservado y lo que entra es la otra medida. Si no, el envío se frenaba igual sin la carrera.
- La corrección de ubicaciones a la vez: la emisión marca también lo que ya estaba reservado.

En los tests de dominio, las filas y las decisiones de prueba llevan además el informe, la empresa y el documento.

### Sin cubrir

- **Las rutas que leen el original no tapan las copias.** Una copia sin decidir la lee la CNRT en el sistema, también una medida nueva que todavía no salió en ningún documento. El criterio pide que el sistema no la tape por su cuenta, y un assert de T1-494 fija que la marca es de un texto en un lugar. Se propone decidirlo en T1-555, antes del primer envío real.
- Un texto parecido pero no idéntico no se detecta (arriba).
- Al reservar, un fundamento ya escrito que contiene ese texto no se revisa: la CNRT lo sigue viendo.
- **Fundamento, en un envío que todavía se puede validar.** Queda un modo de probar textos. Si acierta, 422: no gasta la decisión ni deja rastro, y se puede repetir. Si no acierta, la validación queda hecha, con su auditoría. En un solo fundamento, de hasta 2000 caracteres, entran varios textos a la vez, y tras un acierto se puede achicar hasta el primer fallo. Lo puede hacer solo el Jefe de UP que decide ese envío. Para otro intento hace falta otro envío a validar. No se puso un límite ni un registro de los rechazos.
- **El fundamento de la validación del hecho relevante** (`validarEnvio`, en `comunicaciones.ts`), que también lee la CNRT, se compara con las personas del suceso y no con lo reservado a mano.
- **Una medida igual cargada o cumplida después de emitir puede frenar el envío de un documento que no la lleva**, si ese documento no dejó la suya con `enClaro`. Es a propósito: la hora de carga no alcanza para descartarla. Se sale con otro corte o con `confirmaEnClaro`, y la auditoría guarda los ids posibles sin decir cuál era. Se evitaría guardando con el documento el id de cada medida que lleva.
- El pedido admite hasta 200 marcas (T1-494): con más de 200 entre reservadas y copias nuevas no se podría emitir.
- La pantalla no deja marcar ni confirmar: todo se hace por la API hasta T1-554, que tiene que resolver también el 409 nuevo.

### Verificación

- Los tests por ruta (`src/http/copiasDeLoReservado.test.ts`) se escribieron antes del código, atendidos con `crm_app`: 16 de 19 en rojo. De esos, el del 403 estaba en rojo por un código de error mal escrito en el test: fija algo que ya valía. Otro se quitó porque su resultado dependía de qué pedido ganaba; el que quedó fija el orden. Al de la causa nueva se le corrigió la hora de la firma. La reserva que entra mientras se valida y los de dominio se escribieron después.
- Se probó que fallan si se saca el segundo control de la emisión, el del envío o el turno de las reservas, o si el fundamento se mira antes de ese turno.
- Con Node 24, la base y S3 reales y `--maxWorkers=2`: `modulos/sucesos`, `apps/api` y `apps/worker`, 187 archivos y 3001 tests en verde. `pnpm lint`, tipos, `pnpm limites` y `pnpm trazabilidad`, en verde.
- La corrida completa de `pnpm verificar`, con cobertura, queda para CI. Sin pantallas tocadas, no se corrió Playwright.
- Después de abrir la PR, la revisión independiente encontró dos fallas bajas: el fundamento servía para probar textos sobre un envío ya decidido, y se nombraban medidas que el documento no llevaba. Se escribieron 8 tests por ruta con `crm_app` antes de corregir. El del fundamento y los de la medida cargada después y mientras se emite fallaron por esas fallas. Otros cuatro estaban en rojo porque el test anterior dejaba el reloj corrido, y se corrigió. Uno de dominio se escribió después. No cambió ningún assert que ya estuviera.
- Se probó que fallan si se usa la hora de emisión en lugar de la de lectura, si no se mira lo que decidió el propio documento o si no se mira cuándo se cargó el cumplimiento.
- Con Node 24, la base y S3 reales (MinIO local) y `--maxWorkers=2`: `modulos/sucesos` entero, 132 archivos y 2288 tests en verde. `pnpm lint`, tipos, `pnpm limites` y `pnpm trazabilidad`, en verde. `apps/api` y `apps/worker` no se volvieron a correr.
- La relectura de esa corrección encontró una falla media: con el reloj de la base unos segundos adelantado, una medida reservada que el documento sí llevaba pasaba por posterior y, si su gemela estaba con `enClaro`, el envío se registraba sin 409. Se escribió antes el test por ruta con esa reproducción (201 en lugar de 409) y uno de dominio que recorre las combinaciones de hasta tres medidas iguales; los dos fallaron. Se sacó la hora de carga del cálculo.
- Esa regla contradice asserts que había agregado la corrección anterior, y cambiaron. Todos pedían nombrar solo la medida llevada cuando la hora de carga de la otra era posterior; para eso había que creerle a esa hora:

| Test | Exigía | Exige |
| --- | --- | --- |
| Por ruta: otra igual cargada después de emitir | 409 y auditoría con el id de la llevada | 409 con «lleva 1 de estas 2» y los dos ids; auditoría con `lleva` y `entre` |
| Por ruta: otra igual cumplida después de emitir | 409 con el id de la llevada | 409 con los dos ids |
| Por ruta: otra igual cargada mientras se emitía | 409 con el id de la llevada | 409 con los dos ids |
| Dominio: una llevada y otra igual posterior | El id de la llevada | Las dos como dudosas. Es el mismo caso que dos iguales sin hora, que ya estaba |

  En los cuatro el envío se sigue frenando. El test de «basta con que una de las dos siga reservada» ahora corre con la hora de carga anterior y posterior.
- Tras esta corrección, con Node 24, la base y S3 reales (MinIO local) y `--maxWorkers=2`: `modulos/sucesos` entero, 132 archivos y 2290 tests en verde. `pnpm lint`, tipos, `pnpm limites` y `pnpm trazabilidad`, en verde. `apps/api` y `apps/worker` no se volvieron a correr.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** cuando alguien reserva a mano una causa o una medida del registro semestral, el sistema busca si otra dice exactamente lo mismo y saldría a la vista. Si la hay, no emite el documento y dice en qué suceso está. Quien presenta la reserva también, o la deja a la vista con un motivo escrito. Lo mismo se controla al anotar un envío a la CNRT, también de un documento emitido antes. Lo que reservó una empresa ahora vale para lo que emite cualquier otra. Y quien aprueba o rechaza la hora de un envío no puede copiar en su fundamento un texto reservado.
- **Por qué es sensible:** decide qué datos personales llegan a la autoridad (Ley 25.326, arts. 4, 9 y 10). Si falla, la CNRT lee el nombre que alguien creyó haber reservado. Si frena de más, el registro se puede demorar, y presentarlo tarde se multa (contrato 24).
- **Qué mirar:** solo se reconoce el texto idéntico: con un punto de más o una mayúscula distinta, sale a la vista y nadie avisa. ¿Alcanza con que una persona lea todo antes de enviar? En las consultas del sistema, la CNRT todavía puede leer una copia que nadie decidió: ¿se tapa? Si una empresa quiere mostrar un texto y otra lo mantiene reservado, queda reservado y el envío se frena: ¿está bien? Cualquiera que puede emitir puede dejar una copia a la vista con un motivo, sin que lo apruebe otra persona. Si dos medidas dicen lo mismo a la misma hora y no se sabe cuál llevaba un documento ya emitido, el envío se frena y queda anotado que era una de las dos. Quien decide un envío pendiente puede probar en su fundamento si un texto está reservado: ¿hace falta un límite?
- **Si está mal:** un documento ya enviado no se puede corregir: se emite otro con otro corte y se manda ese. Si frena de más, quien presenta deja la copia a la vista con un motivo, sin tocar el programa. Volver atrás es quitar el control, sin cambios en la base, pero entonces la copia sale a la vista sin que nadie lo decida.
