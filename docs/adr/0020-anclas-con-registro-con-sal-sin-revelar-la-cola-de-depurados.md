# 0020. Anclas de la auditoría: compromiso con sal, sin revelar cuántos registros depurados hay al final de la cadena

Estado: Aceptada por delegación: opción C (revisar al cierre) · Fecha: 2026-12-14 · Aceptada: 2026-12-14, por la sesión de revisión de la PR #299, por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación»; revisable con un ADR nuevo) · Enmienda del punto 1: 2026-12-15, aceptada por delegación por la sesión de revisión de la PR #312 ([T1-301](../../plan/tareas/T1-301-plan-seguimientos-de-las-pr-309-a-312-y-enmienda-del-adr-0020.md); ver «Enmienda del 2026-12-15») · Origen: revisión de la PR #274 (T1-213), seguimiento en [T1-277](../../plan/tareas/T1-277-auditoria-adr-de-compromiso-con-clave-para-las-anclas-sin-revelar-la-cola-de-depurados.md) · Decide: una persona (`requiere-humano`: auditoría inviolable con efecto legal y datos personales)

## Contexto

La cadena de auditoría (REQ-PLA-003; técnico 9.1.4 y 9.2.5; contrato 7.2.9.1) encadena cada registro con SHA-256 **sin sal ni clave** sobre la huella anterior y el contenido (`plataforma/auditoria/src/huella.ts`). Como el dueño de las tablas puede rehacer la cadena desde la base, la integridad la acredita un **ancla**: `anclarCabeza()` verifica la cadena y publica `{ secuencia, huella }` fuera de la base (objeto con bloqueo en modo compliance, parte a la CNRT); `verificarCadena()`, `comprobarRegistro()` y `verificarParaTerceros()` exigen que cada registro anclado siga con la huella publicada.

Un registro puede llevar datos que el historial le **depura** a cualquier otra autoridad: el `motivo` y el `solicitante` de un pedido de una autoridad (Ley 25.326, art. 4 y 5; `seDepuraParaAlgunaAutoridad()` en `historial.ts`). Con SHA-256 sin sal y el resto del contenido a la vista, la huella de un registro depurado, o la de cualquier registro posterior a él, deja confirmar un motivo previsible probando valores (reproducido en 1036 intentos en la revisión de la PR #214). Por eso:

- el historial no devuelve ninguna huella (`plan/decisiones.md`, fila «El historial no devuelve ninguna huella», 2026-12-02), y la verificación para terceros devuelve solo el estado (T1-212);
- desde T1-213, el ancla no publica la cabeza si es un registro depurado, sino **el último registro que no se depura** (`verificar.ts`, líneas 75 y 76: `if (!seDepuraParaAlgunaAutoridad(fila.antes, fila.despues)) anclable = …`).

Quedan dos problemas, los dos de metadatos o contenido de registros depurados que el historial no deja ver:

1. **La cola de depurados.** El ancla se queda en el último registro no depurado. Quien recibe el ancla y conoce la cabeza ve la distancia entre las dos: cuántos registros depurados hay al final de la cadena y, con anclas sucesivas, cuándo se agregaron. La cabeza no es secreta: `verificarParaTerceros()` sin `hasta` responde `hasta` = última secuencia a la CNRT, que es también quien recibe las anclas.
2. **El tramo entre dos anclas** (SPEC.md de `plataforma/auditoria`, «Dos anclas con un registro depurado entre medio»). Con dos anclas `A < N ≤ B` y el contenido de todos los registros de `A+1` a `B` salvo el motivo de `N`, se prueba el motivo de `N` contra la huella publicada de `B`. Hoy lo frena solo que entre dos anclas suele haber registros que ningún historial entrega; un tramo sin otra actividad (la cadena recién empezada, un período en que solo hubo registros de recursos que se exportan a esa autoridad) queda expuesto.

Las dos cosas vienen de lo mismo: lo que sale del sistema es una huella sin sal que cualquiera puede recalcular con contenido conocido. La alternativa que quedó pendiente en `plan/handoff-cierre.md` (sección a) y en `plan/decisiones.md` es un compromiso con clave (HMAC o sal). Cambia lo que se publica o la huella: es una decisión de arquitectura (CLAUDE.md).

Estado al escribir esto (`origin/desarrollo`, `89b4cc1`): T1-213 está integrada y el metadato sigue a la vista (verificado en `verificar.ts`). `anclarCabeza()` todavía no está compuesta en `apps/api` ni en `apps/worker`: no hay anclas publicadas en producción, solo en tests.

## Requisitos de la decisión

- **R1, inalterable**: no se reescribe ni se recalcula ningún registro existente (REQ-PLA-003; contrato 7.2.9.1; ARO art. 6).
- **R2, verificable por terceros sin entregarles secretos ni contenido**: la CNRT sigue verificando con `verificarParaTerceros()`, solo con el estado; nunca recibe una clave, una sal ni un registro (técnico 9.1.4 y 9.2.5; Ley 25.326, art. 4 y 5).
- **R3, nada de lo que se publica deja calcular** cuántos registros depurados hay al final de la cadena ni confirmar el contenido depurado de un registro.
- **R4, verificable durante toda la concesión + 10 años** (contrato 24.3.3): lo que hace falta para verificar un ancla no se pierde aparte de la cadena ni vence.
- **R5, anclas viejas siguen verificando** con las mismas funciones.

## Opciones consideradas

| Opción | Qué se publica | A favor | En contra |
| --- | --- | --- | --- |
| A. Seguir como está (T1-213) y publicar las anclas solo al almacenamiento y a la CNRT | `{ secuencia, huella }` del último no depurado | Sin cambios | No cumple R3: la cola de depurados y el tramo entre anclas siguen a la vista de la CNRT, que recibe las anclas y la última secuencia |
| B. Anclar siempre la cabeza con su huella cruda, solo hacia quien puede ver ese contenido | `{ secuencia, huella }` de la cabeza | Cierra la cola | Nadie fuera del concesionario puede ver los motivos de todas las autoridades: la CNRT no recibiría anclas y el ancla pierde su razón (alguien fuera de la base que la guarde) |
| C. **Registro con sal antes de cada ancla**: `anclarCabeza()` agrega a la cadena un registro con una sal aleatoria y ancla ese registro | `{ secuencia, huella }` de ese registro, que es la cabeza | Cumple R1 a R5 sin cambiar la huella, el formato del ancla ni la verificación; la sal queda en la cadena (no se pierde aparte, R4); toda huella posterior depende de un secreto que ningún historial entrega | Anclar pasa a escribir (un registro por ancla); la sal vive en la base, legible por quien lee `auditoria.registro` (los mismos que ya leen los motivos) |
| D. Compromiso con sal por ancla fuera de la cadena: `compromiso = SHA-256("crm-ancla-v2" ‖ sal ‖ secuencia ‖ huella)`, sal guardada aparte | `{ secuencia, compromiso }` de la cabeza | Cumple R3; no escribe en la cadena | Formato de ancla nuevo y verificación de dos formatos; la sal hay que guardarla aparte de la cadena 10+ años y su pérdida deja el ancla sin verificar (R4); el anclaje interno (con la sal) y el público (sin ella) son dos copias a cuidar |
| E. HMAC con clave guardada fuera de la base (KMS o HSM): `compromiso = HMAC(K, secuencia ‖ huella)` | `{ secuencia, compromiso }` de la cabeza | Cumple R3; un solo secreto | Custodia y rotación de `K` por 10+ años (R4); perder `K` deja sin verificar todas las anclas; si `K` se filtra se pierde la ocultación de todas a la vez; suma un servicio de claves a la infraestructura |
| F. Sal o HMAC **por registro** dentro de la huella de la cadena | Igual que hoy | Oculta toda huella, no solo las anclas | Cambia la fórmula de la huella de una cadena inalterable: hace falta versionarla dentro de la cadena, y una tabla o columna nueva por registro; más riesgo que beneficio mientras ninguna huella de registro salga del sistema fuera de las anclas |

**Cómo verifica un tercero en cada opción (R2).** En ninguna la CNRT recalcula huellas: no recibe contenido. Verifica con `verificarParaTerceros()`, que recorre la cadena en la base y la contrasta con las anclas que pone la composición. En C, la sal es contenido de un registro, que la CNRT nunca recibe; en D y E, la sal o la clave las usa solo el sistema del concesionario al contrastar. Ninguna entrega la clave ni la sal.

## Recomendación

**C, registro con sal antes de cada ancla.** Es la única que cierra R3 sin cambiar la huella, el formato del ancla ni la verificación, y sin un secreto que custodiar aparte de la cadena:

- **Oculta el contenido**: la huella anclada es la de un registro cuyo contenido incluye una sal de 32 bytes aleatorios. Sin la sal nadie puede recalcular esa huella con candidatos, así que no confirma el motivo de ningún registro anterior (problema 2: el tramo entre dos anclas termina siempre en un registro con sal). La sal tampoco se elude por registros posteriores: toda huella que le sigue la encadena.
- **No revela la cola**: el registro anclado es la cabeza en el momento de anclar. La distancia entre el ancla y la cabeza ya no depende de cuántos registros se depuran (problema 1).
- **Binding sin depender de la sal**: aunque alguien con la base lea la sal, no puede reescribir la cadena y seguir dando la huella publicada (SHA-256 resistente a segunda preimagen). La sal solo protege la ocultación, y vive con la misma protección que los motivos que oculta, que están en la misma tabla: guardarla mejor que el motivo no agrega nada.
- **No se pierde aparte (R4)**: la sal está en la cadena, inalterable, en los mismos respaldos y en la exportación completa final (técnico 9.2.6), cuyo destinatario recibe todo el contenido de todos modos.

D queda como segunda opción si no se acepta que anclar escriba en la cadena. E y F no se recomiendan (custodia de la clave por 10+ años; cambio de la fórmula de la cadena).

## Decisión (opción C)

*Aceptada por delegación (2026-12-14, [T1-295](../../plan/tareas/T1-295-plan-aceptacion-del-adr-0020-y-seguimientos-de-las-pr-299-y-301.md)), con dos condiciones para la implementación en [T1-277](../../plan/tareas/T1-277-auditoria-adr-de-compromiso-con-clave-para-las-anclas-sin-revelar-la-cola-de-depurados.md): un test de que el registro de ancla no sale por el historial, los logs ni los eventos (punto 3), y que la periodicidad fija (punto 4) se decide y se programa en `apps/worker` ([T1-290](../../plan/tareas/T1-290-worker-anclar-la-cabeza-con-periodo-fijo-y-publicar-los-anclajes-en-el-almacen-de-anclas.md)), no en `plataforma/auditoria`. El punto 5 queda como criterio de [T2-69](../../plan/tareas/T2-69-stc-aviso-de-cambio-prueba-y-acceso.md) (la exportación de STC «con la huella de la cadena»). Dónde se publican los anclajes lo decide el [ADR 0021](0021-anclajes-publicados-al-alcance-de-la-api.md).*

1. **Qué se ancla** (texto enmendado el 2026-12-15; el original está citado en «Enmienda del 2026-12-15», abajo). `anclarCabeza(db, publicar, opciones)`, en dos pasos y sin recibir una transacción del llamador:
   1. **verifica en una foto de solo lectura**: recorre la cadena completa (contra los anclajes anteriores, como hoy) en una transacción REPEATABLE READ `read only` propia, sin tomar ni leer la cabeza (`crm_app` no puede, ADR 0011) y sin frenar a las escrituras auditadas. Si no verifica, no escribe ni publica y lanza;
   2. **en una transacción corta READ COMMITTED** toma la cabeza con `auditoria.tomar_cabeza()` (la misma función `SECURITY DEFINER` que usa `auditar()`, que frena a las demás escrituras auditadas mientras dura), verifica **entera la cola nueva**, la que se confirmó después de la foto (enlazada por `huella_anterior` desde el último registro verificado en el paso 1 hasta la cabeza tomada), y que la cadena termine en esa cabeza. Si no verifica, no escribe ni publica y lanza. Si verifica, en esa misma transacción agrega con `auditar()` el **registro de ancla**: `actor` `sistema:auditoria.ancla`, `accion` `anclar`, `recurso` `auditoria.ancla/<secuencia verificada>`, `antes` `null`, `despues` `{ sal }` con 32 bytes de `crypto.randomBytes` en hex. Ninguna otra cosa en el registro;
   3. confirma esa transacción y **después** publica `{ secuencia, huella }` del registro de ancla. Publicar antes de confirmar dejaría, si la transacción falla, un ancla de un registro que no existe (la verificación siguiente lo daría como `cadena-recortada`). Si `publicar` falla, el registro de ancla queda sin anclar y no pasa nada: lo cubre el ancla siguiente.

   Un error de serialización (`40001`) o un interbloqueo (`40P01`) reintenta la transacción corta (paso 2), con un tope de intentos y espera; la foto del paso 1 no se repite. Con la cabeza tomada nadie la mueve mientras dura el paso 2, así que las escrituras auditadas concurrentes no lo hacen fallar.

2. **Se deja de saltear depurados.** El registro anclado es siempre el de ancla, que nunca se depura; la regla de T1-213 (`anclable` = último no depurado) se retira de `anclarCabeza()`. `seDepuraParaAlgunaAutoridad()` sigue en el historial.
3. **El registro de ancla no sale por ningún lado** (Ley 25.326, art. 4 y 5; técnico 9.1.4): `historialDelModulo` no lo entrega a ningún módulo (su recurso es de `auditoria`, no de un módulo: tiene que quedar probado), `verificarParaTerceros()` sigue con solo el estado, `comprobarRegistro()` sigue siendo de uso interno. La sal nunca va en un log, un evento ni una respuesta.
4. **Cuándo se ancla**: con una periodicidad fija (por ejemplo, diaria) que no dependa del contenido, nunca a raíz de un pedido de una autoridad: el momento del ancla no tiene que decir nada de los registros.
5. **Toda huella de la cadena que salga del sistema sale por `anclarCabeza()`.** Una exportación que pida «la huella de la cadena» (por ejemplo, REQ-STC de exportación de un período «con la huella de la cadena de REQ-PLA-003») lleva un ancla hecha así, no la huella cruda de la cabeza, que volvería a abrir el problema 2. La exportación completa final (técnico 9.2.6) no cambia: entrega todo el contenido.
6. **Anclas ya publicadas y cadena existente (R1, R5).** No se reescribe nada. Las anclas viejas son `{ secuencia, huella }` de un registro de la cadena, igual que las nuevas: `verificarCadena()`, `comprobarRegistro()` y `verificarParaTerceros()` las siguen contrastando sin cambios, mezcladas con las nuevas. Lo que una ancla vieja ya dejó ver (la cola de depurados de ese momento, el tramo hasta ella) no se puede retirar; a la fecha no hay anclas publicadas en producción, así que si se acepta antes de componer el ancla, no va a haber ninguna vieja fuera de los tests.
7. **Fuera de alcance**: dejar que la CNRT pase sus propias anclas a `verificarParaTerceros()` (hoy las pone la composición y el pedido no puede: no es un oráculo). Con C seguiría sin poder probar candidatos, porque no tiene la sal, pero cambia el contrato de la verificación para terceros: si se quiere, otra tarea.

Citas: Ley 25.326, art. 4 (calidad y finalidad de los datos) y art. 5 (consentimiento y cesión); técnico 9.1.4 y 9.2.5 (registros inviolables, auditables por la CNRT en integridad y trazabilidad); contrato 7.2.9.1 y 24.3.3; REQ-PLA-003.

## Enmienda del 2026-12-15 (punto 1)

*Aceptada por delegación (2026-12-15, sesión de revisión de la PR #312, [T1-301](../../plan/tareas/T1-301-plan-seguimientos-de-las-pr-309-a-312-y-enmienda-del-adr-0020.md); `plan/decisiones.md`, «Aceptadas por delegación»). Revisable al cierre, con el resto del ADR.*

**Qué cambia.** El punto 1 decía «en una sola transacción» REPEATABLE READ que verificaba la cadena completa y agregaba el registro de ancla, reintentando todo ante un error de serialización. Pasa a dos pasos: la verificación larga en una foto REPEATABLE READ de solo lectura y una transacción corta READ COMMITTED que toma la cabeza con `tomar_cabeza()`, verifica entera la cola confirmada después de la foto y el final contra la cabeza, y agrega el registro de ancla; solo se reintenta la transacción corta.

**Por qué.** Con escritores concurrentes, la transacción única no anclaba nunca: cada escritura auditada confirmada mientras recorría la cadena movía la cabeza, y el `auditar()` del registro de ancla fallaba por serialización en cada intento, hasta agotar los reintentos. Lo encontró la implementación de [T1-277](../../plan/tareas/T1-277-auditoria-adr-de-compromiso-con-clave-para-las-anclas-sin-revelar-la-cola-de-depurados.md) (PR #312, test «con escrituras auditadas confirmadas desde otra conexión mientras recorre la cadena, ancla igual», `plataforma/auditoria/src/ancla.test.ts`), y es el diseño que quedó integrado en `desarrollo` (`d7803b3`, `anclarCabeza`, `verificarHastaLaFoto` y `agregarRegistroDeAncla` de `plataforma/auditoria/src/verificar.ts`).

**Qué no cambia.** Lo que se ancla y se publica (el registro de ancla con sal, `{ secuencia, huella }`), publicar solo después de confirmar, no anclar una cadena que no verifica (ahora también si la cola nueva no verifica o la cabeza no la sigue) y los puntos 2 a 7. Lo que verifica el paso 2 es todo lo que el paso 1 no vio, así que el registro de ancla sigue cubriendo una cadena verificada entera hasta la cabeza.

**Seguimientos** (revisión de la PR #312): [T1-302](../../plan/tareas/T1-302-auditoria-seguimientos-del-ancla-en-dos-pasos.md) suma el test de un registro de la cola nueva alterado entre la foto y `tomar_cabeza()`, fija READ COMMITTED de forma explícita en la transacción corta y alinea `docs/arquitectura.md` y los títulos de los tests con este texto.

Texto original del punto 1 (2026-12-14), conservado:

> 1. **Qué se ancla.** `anclarCabeza(db, publicar, opciones)`, en una sola transacción:
>    1. verifica la cadena completa (contra los anclajes anteriores, como hoy); si no verifica, no escribe ni publica y lanza;
>    2. agrega con `auditar()` el **registro de ancla**: `actor` `sistema:auditoria.ancla`, `accion` `anclar`, `recurso` `auditoria.ancla/<secuencia verificada>`, `antes` `null`, `despues` `{ sal }` con 32 bytes de `crypto.randomBytes` en hex. Ninguna otra cosa en el registro;
>    3. confirma la transacción y **después** publica `{ secuencia, huella }` de ese registro. Publicar antes de confirmar dejaría, si la transacción falla, un ancla de un registro que no existe (la verificación siguiente lo daría como `cadena-recortada`). Si `publicar` falla, el registro de ancla queda sin anclar y no pasa nada: lo cubre el ancla siguiente.
>
>    Con REPEATABLE READ, `auditar()` puede fallar por serialización si otra escritura movió la cabeza: se reintenta todo el ancla (verificar y agregar), como cualquier caso de uso.

## Consecuencias

- **Implementación (T1-277, una vez aceptado), solo en `plataforma/auditoria`**: `anclarCabeza()` escribe el registro de ancla y publica después de confirmar; se retira la regla del último no depurado; SPEC.md, «Qué se ancla» y «Dos anclas con un registro depurado entre medio», se actualizan. Tests con REQ-PLA-003 en el título: con registros depurados al final de la cadena, el ancla publicada es la cabeza (el registro de ancla) y no deja calcular cuántos depurados hay; la huella publicada no se recalcula sin la sal; `verificarCadena()` y `comprobarRegistro()` pasan con anclas viejas (último no depurado) y nuevas mezcladas y delatan una reescritura; el historial de ningún módulo entrega el registro de ancla; si la cadena no verifica, no se escribe ni se publica; si la transacción falla, no se publica. Ningún test existente se afloja: los de T1-213 que esperan el último no depurado se reemplazan por los de esta regla, citando este ADR.
- **Rol**: quien ancle (el worker, ADR 0018) necesita lo que ya usa `auditar()`; sin permisos nuevos sobre `auditoria`.
- **Volumen**: un registro por ancla (con anclas diarias, unos 365 por año), despreciable frente al resto de la cadena.
- **Queda a la vista** el volumen de registros por período (la diferencia de secuencias entre anclas), que ya es público para la CNRT por `verificarParaTerceros()`.
- **Composición**: cuando se monte `anclarCabeza()` (otra tarea, en `apps/worker`), la periodicidad fija y los destinos de `publicar` se deciden ahí; este ADR solo exige que no dependan del contenido.
- **Revisión**: si alguna vez una huella de un registro que no sea de ancla tiene que salir del sistema, reconsiderar F.
