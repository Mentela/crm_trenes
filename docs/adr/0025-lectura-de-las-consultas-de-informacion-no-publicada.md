# 0025. Qué guarda cada consulta de información no publicada y quién lee las de todos los módulos

Estado: Propuesta · Fecha: 2026-12-30 · Decide: la sesión de revisión, por delegación (ADR 0022): deja vigentes todos los ADR anteriores y no cambia los controles · Origen: T2-94 · Aplica: T2-95, y después T2-07, T2-10, T2-14, T2-15, T2-18, T2-20, T2-26, T2-81, T2-92, T2-93 y T2-96

## Contexto

Ningún operador vinculado puede recibir información privilegiada sobre capacidad, programación o futuras restricciones antes de su publicación (contrato 7.2.10.2; 5.000 UP por infracción, anexo IV 5.2). REQ-ACC-019 pide probarlo con un informe: quién vio qué, y cuándo, antes de cada publicación. Esos datos están en tráfico, boletines y acceso, y el informe lo arma acceso.

Hoy no se puede, por tres motivos:

1. **La consulta auditada no dice lo necesario.** `auditarConsulta` recibe actor, recurso y unos `parametros` libres (`plataforma/auditoria/src/auditar.ts`, líneas 80 a 91). No exige empresa, línea ni resultado. Usa la acción `consulta`, la misma que las consultas de la CNRT y las lecturas de rutas reservadas (`apps/api/src/auditoria.ts`, líneas 54 a 68), así que después no se distinguen.
2. **Un módulo no lee el historial de otro.** `historialDelModulo` está atado a un módulo y rechaza cualquier otro (`plataforma/auditoria/src/historial.ts`, líneas 134 a 137).
3. **Un rechazo puede no dejar rastro.** `leerVersion` de acceso responde 404 sin auditar (`modulos/acceso/src/aplicacion/versiones.ts`, líneas 598 a 614).

**Un registro no se corrige después:** la base rechaza el UPDATE y el DELETE (`plataforma/auditoria/db/migraciones/0001-registro.sql`, líneas 77 y 78). Un campo que falte hoy falta para siempre. Por eso se decide antes de que los módulos empiecen a registrar.

### Lo que cuesta cada consulta

La cadena tiene una sola cabeza para todo el sistema. `auditar` la bloquea hasta el fin de la transacción (`auditar.ts`, líneas 31 a 49; `0003-dueno-propio.sql`, líneas 25 a 32). Mientras tanto, ninguna otra escritura auditada avanza, sea del módulo que sea.

El repo no tiene medido cuántos registros por segundo aguanta: el SPEC de auditoría mide el tamaño de un registro (menos de medio segundo con el máximo de 128 KiB), no la espera. **Estos números son de una prueba corta hecha para este ADR**, el 2026-12-30.

| Caso, con 10 pedidos a la vez | Registros o pedidos por segundo | p95 |
| --- | --- | --- |
| Un registro en su propia transacción | 239 / 447 / 494 | 106 / 42 / 27 ms |
| La transacción sigue 5 ms más con la cabeza tomada | 86 / 109 / 121 | 232 / 171 / 121 ms |
| La transacción sigue 20 ms más | 27 / 40 / 41 | 896 / 385 / 386 ms |
| Listado de 25 datos, un registro por dato | 8 / 26 / 26 pedidos | 2.586 / 589 / 467 ms |
| Listado de 25 datos, un solo registro | 51 / 264 / 267 pedidos | 459 / 64 / 46 ms |

Son tres vueltas de 4 s por caso, con `auditar()` y `crm_app`, Node 24 y PostgreSQL 17.5 en Docker, `fsync` y `synchronous_commit` prendidos. La máquina tiene 4 núcleos y estaba compartida: la primera vuelta coincidió con más carga de otros procesos. Un pedido solo tarda unos 2 ms (mediana de 1,8 a 2,7). Con 20 a la vez no rinde más que con 10. Cada registro ocupa unos 920 bytes con sus índices.

**Sirven para comparar los casos, no como capacidad de producción:** la base estaba en la misma máquina. Con la base en otra, cada ida y vuelta por la red se suma al tiempo con la cabeza tomada. Son de la primera versión de este ADR: no se volvió a medir al sumar campos.

Lo que muestran: lo caro no es auditar una lectura, sino retener la cabeza y repetirla por cada fila.

## Opciones consideradas

| Opción | A favor | En contra |
| --- | --- | --- |
| A. **Un puerto de lectura en `plataforma/auditoria`, solo para estas consultas** (la que prefiere la sesión de revisión) | Una sola fuente, la que no se puede alterar. Sale una lista cerrada de campos. No copia datos personales. `historialDelModulo` no cambia | Acceso lee registros de otros módulos: es una excepción y hay que acotarla. La base no la impone (ver «Permisos») |
| B. Cada módulo publica sus consultas como evento y acceso las guarda | Sigue el patrón de eventos (ADR 0003 y 0012). Acceso no lee la auditoría | Duplica quién leyó qué en el outbox y en una tabla de acceso, más fácil de alterar que la cadena. El informe puede salir incompleto si falta entregar un evento, y sale «vacío» cuando no lo está. No ahorra la cabeza: igual hay que auditar. Un rechazo necesita además una transacción propia para publicar |
| C. Ampliar `historialDelModulo` a varios módulos | Reusa lo que hay | Pide la lista de recursos, cada uno con su empresa y su ramal (`historial.ts`, líneas 41 a 49), y acceso no conoce los de tráfico. Devuelve `antes` y `despues` enteros (líneas 194 a 208). Afloja, para todos, la regla de que un módulo no lee a otro |
| D. Una cadena aparte para las consultas, con su propia cabeza | Las lecturas no frenan a las escrituras | Otra cabeza, otra ancla y otra verificación (ADR 0020 y 0021). Es mucho para un volumen que hoy no se conoce. Los campos de este ADR no la impiden después |

## Decisión propuesta

**La A.** La sesión de revisión la eligió el 2026-12-30 y resolvió los siete puntos que estaban abiertos. Están escritos acá, cada uno con su motivo.

### 1. Qué guarda cada consulta

Una función nueva, `auditarConsultaNoPublicada`, con la acción propia **`consulta-no-publicada`**. Valida los campos antes de tomar la cabeza y no acepta otros. **`auditar()` rechaza esa acción:** hoy `accion` es texto libre (`auditar.ts`, línea 11), y así solo la función propia la escribe. `auditarConsulta` queda como está, para la CNRT.

**El actor lo arma la función,** no el módulo: recibe el `Usuario` y aplica una sola regla, la que ya usa la API (`apps/api/src/auditoria.ts`, línea 53): `cnrt:<id>` si tiene el rol `cnrt`, y `usuario:<id>` si no. Con prefijos elegidos por cada módulo, un filtro por usuario dejaría filas afuera sin avisar.

| Campo | Qué es |
| --- | --- |
| `esquema` | `1`. Si los campos cambian, sube, y el puerto sabe leer los dos |
| `empresaDelUsuario` | La empresa de quien consulta, tomada de su token, en ese momento |
| `resultado` | Si se permitió o se rechazó, con los dos valores que fija el criterio de T2-94 |
| `datos` | Uno por cada dato que se entregó o se rechazó, con los campos que siguen. Nunca vacío |
| `datos[].recurso` | `<modulo>.<entidad>/<id>` |
| `datos[].empresa` | La dueña del dato, como el `empresa_id` de las tablas |
| `datos[].linea` | La línea, o `null` si rige en toda la concesión |
| `datos[].ramales` | La lista de ramales, o `null` si rige en toda la línea. **Una lista vacía es un error** |
| `datos[].tipoDeDato` | Lista cerrada: `capacidad`, `programacion`, `restriccion` (solo futura), `criterios`, `procedimiento` o `convenio-modelo` |
| `datos[].periodo` | `desde` y `hasta` (este puede faltar), o `null` si el dato no tiene período |
| `datos[].version` | El número de versión. **Obligatorio** |
| `datos[].publicacionId` | La publicación que cubre esa versión, o `null` si no estaba publicada |

El recurso y la hora ya los guarda el registro. La hora la pone la base.

**Qué se registra:**

1. Toda entrega de un dato **no publicado**, a quien sea.
2. Todo rechazo de un dato no publicado que existe, también si la respuesta es 404.
3. **Toda entrega a un vinculado de un dato de estos tipos que el módulo cree publicado,** con su `publicacionId`.

**No se registra** lo publicado que lee quien no es vinculado, un id que no existe, un listado que no mostró nada de lo anterior, ni el 403 por rol que da el plugin antes de llegar al módulo (`plataforma/identidad/src/plugin.ts`, línea 187): ahí todavía no se sabe qué dato era.

**No son de estos tipos** una restricción que ya rige ni los datos de los propios trenes de un operador (su surco otorgado, su AUV). No pasan por acá y nunca dan 503 por esto.

**Por qué:**

- **El error peligroso es que un módulo crea publicado algo que no lo está.** Sin la regla 3 no deja registro y el informe sale vacío. Con ella, acceso lo comprueba por su cuenta (sección 2).
- **Hay dos empresas y hacen falta las dos.** La del dato filtra quién puede ver el informe. La del usuario dice si era de una vinculada: acceso no sabe a qué empresa pertenece cada usuario, y mirarlo hoy en Keycloak no dice dónde estaba ese día.
- **No se guarda si el usuario era vinculado.** Lo calcula acceso con su historial, a la fecha de la consulta (T2-96): una vigencia se puede corregir y el registro no.
- **Una entrada por dato, con la lista de ramales.** Con una por ramal, un listado de 200 datos con tres ramales cada uno pasa los 128 KiB que admite `auditar()` (lo calcularon dos revisiones) y no se entrega nunca.

### 2. Cuándo está publicado un dato

- **Cada publicación lista los recursos y las versiones que cubre,** fijados en su misma transacción. Un dato está publicado solo si una publicación nombra esa versión. Comparar fechas no alcanza: las filas llevan la hora en que empezó su transacción, así que una versión que se confirma después de publicar puede parecer anterior.
- **Si el módulo no puede saber qué publicación cubre una versión, la trata como no publicada.** Vale también mientras el evento de la publicación no le llegó.
- **Un dato de estos tipos sin versión no se puede publicar:** el módulo la agrega. Las restricciones que publica boletines siguen la misma regla.
- **Los documentos de acceso cubren una sola versión.** Publicar una de los criterios, o que empiece a regir una del procedimiento o del convenio modelo, es la publicación de esa versión, y su `publicacionId` es el id de la versión. Así la vigente la sigue leyendo cualquier operador, como hoy (contrato 7.2.10.1).
- **Acceso no le cree al registro.** Comprueba que esa publicación exista, cubra esa versión y sea anterior a la consulta. Si no, alerta. También alerta si un vinculado recibió algo con `publicacionId` en `null`.

### 3. El orden de un pedido

Vale para un dato pedido por id, por versión o por día. «Ocupada» es que no se pudo registrar dentro del plazo de la sección 6.

1. **El plugin** mira el token y el rol, como hoy: 401 o 403.
2. **El módulo busca solo entre lo publicado,** con el permiso y el alcance de esa ruta (`exigir`, `filtroDeAlcance`), antes de entregar o de registrar.
   - Está, pero fuera de su alcance: el 404 de siempre. **Sin lugar y sin registro.**
   - Está, y quien pide no es vinculado: se entrega. **Sin lugar en el tope y sin registro.**
   - Está, y es vinculado: sigue en el paso 4.
   - No está: sigue en el paso 3.
3. **Busca entre lo no publicado,** con la empresa, la línea y el rol de quien pide.
   - No existe: 404, como hoy. **Sin lugar y sin registro.**
   - Existe y no lo puede leer (un vinculado nunca puede): es un rechazo. Sigue en el paso 4.
   - Existe y lo puede leer: sigue en el paso 4.
4. **Suelta la conexión, toma un lugar** (sección 6) y registra en una transacción propia y corta.
5. **Contesta.**

| Caso | Quedó registrado | No se pudo registrar |
| --- | --- | --- |
| Rechazo | El 404 de siempre | **El mismo 404,** y una línea en el log |
| Un vinculado y algo publicado | Se entrega | 503 `auditoria-ocupada`, sin el dato |
| El programa en curso y el personal que opera | Se entrega | **Se entrega,** y una línea en el log |
| Cualquier otra entrega de algo no publicado | Se entrega | 503 `auditoria-ocupada`, sin el dato |

- **Qué se lee sin mirar el alcance.** Que algo esté publicado no abre la ruta. Hoy cualquier usuario autenticado lee la versión vigente del procedimiento y del convenio modelo (`versiones.ts`, líneas 594 a 614), y T2-07 pide lo mismo para los criterios: son para todos los operadores (contrato 7.2.10.1; REQ-ACC-018). **Son esos tres y ninguno más.** Las rutas de capacidad, programación y restricciones piden `exigir`, según los criterios de T2-10, T2-15, T2-18, T2-20 y T2-81; que lo publicado de esos temas llegue a todos es de T2-93 y T2-97.
- **Una versión reemplazada** del procedimiento o del convenio modelo da 404 a quien no es concesionario, como hoy, aunque haya estado publicada; un programa ya reemplazado por otro publicado, también a un operador. No es un rechazo de algo no publicado: no se registra. En los criterios vale lo que fije T2-07, que en su PR, todavía abierta, deja leer toda versión publicada.
- **Nada de esto revela si hay un borrador.** Quien no puede leerlo recibe el mismo estado y el mismo código, exista o no y haya lugar o no. El 503 lo recibe solo quien podía leer el dato, o un vinculado sobre algo ya público; a un vinculado nunca se le dice que el lugar ocupado es el suyo. Los rechazos se cuentan aparte de las entregas (sección 6): si compartieran el lugar, la respuesta de una lectura publicada delataría que el borrador pedido a la vez existe. Tampoco hay un 403 para el vinculado que pide un borrador: le confirmaría que existe.
- **Queda el tiempo.** El 404 de algo que existe tarda siempre algo más, porque se registra antes de contestar, y hasta 2 s más si la auditoría está ocupada o si el propio usuario manda muchos pedidos a la vez: es el plazo total de la sección 6, con la espera de una conexión incluida. Los ids son al azar (`plataforma/nucleo/src/ids.ts`), pero un día o un número de versión se adivinan: ahí la demora puede delatar que hay algo sin publicar, no qué dice. Se acepta, porque emparejarlo haría esperar a todo 404 de esas rutas y cada intento queda registrado con quién lo hizo; por eso una versión puntual conviene pedirla por su id.
- **Si el registro se confirma justo cuando vence el plazo,** cuenta como no registrado y se contesta por la última columna. **Puede haber registro de una entrega que no se hizo, nunca una entrega a un vinculado sin registro.** Tampoco prueba que la persona la recibió. Un rechazo o un programa en curso pueden quedar en los dos lados, el registro y el log.
- **Por día,** a quien no puede leer lo no publicado se le sirve la última versión publicada. A quien puede, la última: si no está publicada, sigue en el paso 3.
- **Si la auditoría falla por otra causa,** la entrega da 500 en lugar de 503, también sin el dato. El rechazo y el programa en curso no cambian.
- **Un listado** sigue el mismo orden: muestra lo publicado y, a quien puede, lo no publicado, con un solo registro. Lo que no se muestra no es un rechazo. A quien no es vinculado y solo recibe lo publicado no le toma lugar.

**Personal que opera** es quien tiene el rol `concesionario`, es de la empresa concesionaria y **no** tiene una designación vigente de vinculado; el designado es un vinculado más (REQ-ACC-019): 503 si la auditoría está ocupada y pide el programa publicado, 404 si pide uno que no lo está. **En curso** quiere decir que el período del dato incluye el momento de la consulta: con la auditoría ocupada, un programa futuro sin publicar da 503 también a ellos. La excepción vale si lo único no publicado que se pide es el programa en curso; un listado que lo mezcla con otros días da 503.

**Por qué:** negarle el programa del día a quien opera los trenes es peor que perder ese registro. Negárselo a un vinculado no frena la operación, y entregárselo sin registro reabre el hueco que cierra la regla 3.

**El log.** La línea lleva el código `consulta-no-publicada-sin-registro`, el resultado, el recurso, el `traceId`, el id interno del usuario y su empresa. No lleva nombre ni correo. Sin el id y la empresa no se sabría quién lo intentó. No se inventa un registro después.

### 4. Qué devuelve el puerto

- **Recibe** el período; una lista de usuarios (ids sin prefijo) o de empresas de usuario; y el alcance de quien pide: **empresas, líneas y ramales**, como `Alcance` (`plataforma/identidad/src/permisos.ts`). Si falta algo, es un error y no «todas».
- **Empresa y línea, como `dentroDeAlcance`:** quien está restringido a algunas líneas no ve un dato sin línea, y el informe dice qué alcance cubre.
- **Ramales, con uno en común alcanza.** Quien tiene alcance de algunos ramales ve el dato si comparte al menos uno; uno de toda la línea (`null`) los comparte. Se le muestran los suyos y una marca de que hay otros. Si se exigieran todos, se le escondería una alerta.
- **Primero valida y después filtra.** Lee todas las filas de la acción y del período, y valida cada una antes de filtrar. Si filtrara antes por el contenido, un registro mal formado desaparecería sin aviso.
- **Un registro ilegible no frena ni se calla,** y uno con un actor de otro formato cuenta como ilegible. El resultado sale marcado **incompleto**, con la secuencia y la hora de cada uno y nada más. Un informe incompleto nunca se muestra como «vacío». La marca queda para siempre: el registro no se puede corregir.
- **Devuelve** una fila por dato: secuencia, hora, actor y los campos de la tabla. Va por páginas con tope sobre las filas leídas, así que una página puede venir vacía y tener siguiente. El informe es completo recién con la última.
- **Nunca devuelve** huellas, `antes` y `despues` crudos, ni registros con otra acción.
- **El informe lleva siempre un texto fijo:** puede faltar un rechazo, o una lectura del programa en curso por el personal que opera, si no se pudo registrar, y se busca en el log por su código. La aplicación no lee el log, así que no afirma que los hubo ni que no. Dice desde cuándo hay log disponible solo si esa fecha está configurada; si no, dice que no se sabe.

**El índice.** La base suma un índice parcial por hora, solo para esta acción. El que hay por actor (`0001-registro.sql`, línea 32) sirve para buscar por usuario, no para leer el período entero. La tabla está particionada y PostgreSQL no permite `create index concurrently` sobre la tabla madre; además, cada migración corre en una transacción (`plataforma/db/src/migrador.ts`, línea 90). **Crearlo con la tabla cargada frena toda escritura auditada mientras dura:** se crea antes de producción. Si ya hubiera datos, va partición por partición, fuera del migrador, y después se une al de la madre.

### 5. Quién lee, con qué permisos y qué datos personales salen

- **En la aplicación, solo el informe de acceso.** El puerto sale por un punto de entrada propio del paquete, lo arma `apps/api/src/composicion.ts` y se lo pasa a acceso, como los del ADR 0009. Un test falla si otro paquete lo importa: `pnpm limites` no lo frena, porque todo módulo puede importar la plataforma.
- **La persona** tiene el rol `concesionario`, es de la empresa concesionaria y no es vinculada, tampoco por designación. Ve solo lo de su alcance. Lo exige acceso (T2-96), y cada lectura del informe se audita con `auditarConsulta`.
- **En la base no hay un rol ni un permiso nuevo** (ADR 0011 y 0018). El puerto usa `crm_app`, que ya tiene SELECT sobre todo `auditoria.registro` (`0003-dueno-propio.sql`, línea 130). `crm_worker` lo hereda. **Por eso el límite lo pone el código, no la base,** igual que con `historialDelModulo`. Una función `SECURITY DEFINER` no agregaría nada mientras `crm_app` conserve ese SELECT, y quitárselo toca el historial y la verificación: sería otro ADR.
- **Por el puerto salen** (Ley 25.326) el identificador interno del usuario, su empresa, qué consultó, cuándo y el resultado. **No salen** nombre, correo, IP, `traceId`, URL ni texto libre: no se guardan en estos registros. Si el informe muestra un nombre, lo busca aparte.
- **Lo que leyó cada persona queda en claro en la cadena y sale en la exportación completa,** con el id interno y sin nombre. Se acepta porque es la prueba de una infracción de 5.000 UP y el actor ya va en todo registro. La auditoría se exporta siempre entera, se pidan o no los datos reservados, para que se pueda recalcular la cadena (ADR 0015 y 0016). La pide alguien con el rol `administracion`, la aprueba otra persona, y es el paquete de la entrega final (técnico 9.2.6). Se descartó guardar un compromiso con sal y el detalle en una tabla reservada: borrado el detalle, la consulta ya no se prueba. «Interpretación: validar con el asesor».
- **Finalidad (art. 4):** solo controlar el acceso anticipado del contrato 7.2.10.2. No sirve para medir cómo trabaja una persona. Por eso el puerto no acepta un pedido sin período ni sin usuarios o empresas.
- **Conservación:** quedan con la auditoría, toda la concesión y 10 años más (contrato 24.3.3 y 7.2.9.1). El art. 4 pide destruir el dato que ya no hace falta, y la cadena no permite borrar. «Interpretación: validar con el asesor».
- **El log es la única constancia de lo que no se pudo registrar,** y lleva el id y la empresa de una persona. Su finalidad es la misma: completar este informe, no medir a nadie. **Quién lo lee y cuánto se guarda no está definido en el repo, y lo decide Lorenzo:** ya está pendiente en el [handoff](../../plan/handoff-cierre.md), sección c. **Es una condición antes de producción.** Se recomienda guardarlo al menos lo que cubra el informe, y que lo lea solo quien controla el acceso anticipado y quien opera el sistema. Este ADR no fija el plazo.

### 6. Cómo se cuida la cabeza de la cadena

1. **Una transacción propia y corta, con nada más adentro.** La función recibe la conexión y rechaza una transacción abierta: `enTransaccion` la reusaría (`plataforma/db/src/pool.ts`, líneas 37 a 43) y el registro se perdería al revertir.
2. **Un registro por pedido, no por fila.** Por eso `datos` es una lista. Cada listado se prueba de punta a punta con su página más grande y los ramales que admita el módulo; si no entra en 128 KiB, se baja el tope de esa página.
3. **Registrar tiene un plazo total de 2 s,** que cuenta la aplicación desde el paso 4: lugar, conexión, cabeza y confirmación. Solo acorta la espera propia: no protege a los demás.
   - En la base, `tomar_cabeza()` corre, dentro de la transacción, con `statement_timeout` igual a lo que queda del plazo. `lock_timeout` no alcanza: PostgreSQL lo aplica a cada candado y no a la suma. En una prueba con dos transacciones encadenadas y 1 s de tope, `lock_timeout` cortó a los 1,9 s y `statement_timeout` a 1,0 s.
   - Vencido el plazo, no se confirma nada más: la transacción se revierte, y una conexión que llega tarde (el pool espera hasta 5 s, `apps/api/src/arranque.ts`, línea 191) se devuelve sin usar. El lugar se libera cuando la conexión quedó libre, no al contestar.
4. **A los demás los protege un máximo en curso, con dos cuentas separadas:** las entregas, 3 por proceso y 1 por usuario; los rechazos, 2 por proceso y 1 por usuario. El pool es de 10, así que quedan al menos 5 conexiones que estas consultas no retienen mientras esperan la cabeza. El lugar se espera en memoria, sin conexión tomada, dentro del plazo. **Toman lugar solo los pedidos que llegan al paso 4.** Si el lugar ocupado es el del propio usuario, donde la tabla dice 503 va 429, salvo a un vinculado, que recibe siempre 503; los dos con `Retry-After`. La cuenta es por proceso, como los topes de subidas (`apps/api/src/limiteDeSubidasDeLaConstatacion.ts`).
5. **La lectura del programa en curso tiene una reserva propia y chica de conexiones** (se proponen 2), aparte del pool de 10. La usa esa ruta para todo lo que lee antes de contestar, también si el usuario es vinculado. Nada que espere la cabeza la toca: el registro va por el pool común. La suma T2-20. **No alcanza a un subcontratista:** antes de llegar a la ruta, el plugin lee sus ramales por el pool común (`plataforma/identidad/src/plugin.ts`, líneas 94 y 189) y, sin conexión en 2 s, lo deja sin alcance; con el pool lleno recibe 404. Hace falta porque las demás escrituras auditadas esperan la cabeza sin tope y con su conexión tomada: diez alcanzan para llenar el pool.
6. **Ninguna pantalla repite sola estas consultas,** como en el ADR 0024.
7. **No se agrupan lecturas repetidas** en un solo registro: se perdería cuándo fue cada una, que es lo que pide el requisito.

Los valores de 2 s, los lugares (3, 2 y 1) y las 2 conexiones de la reserva son una propuesta, no salen de una medición. T2-95 y T2-20 los prueban con la cabeza tomada.

### 7. Webhooks

**Nada no publicado sale por webhook a ningún operador, vinculado o no.** El contrato 7.2.10.1 pide que la información llegue a todos a la vez, y un webhook no tiene un usuario que registrar. Sí sale lo propio de cada operador: la respuesta a su pedido y los cambios de sus trenes, sin capacidad ni programación de otros. A la AC y a la CNRT, según lo ya decidido. El test lo lleva T2-26.

## Consecuencias

- **Cambian tareas ya escritas.** Lo hace una PR de plan si esto se acepta; la lista está en la nota de T2-94. T2-07 se hizo en paralelo: si entra antes, sus consultas quedan con la forma vieja y el puerto no las lee. Se cambian antes de producción, que es cuando el registro pasa a valer.
- **Con la auditoría trabada,** un vinculado no recibe ni lo publicado, y el personal de la concesionaria no ve lo futuro sin publicar. El programa en curso sigue saliendo mientras su reserva tenga una conexión libre. **Lo publicado para los demás sale mientras queden conexiones libres:** si las demás escrituras auditadas ocupan las 10, esas lecturas fallan a los 5 s, como hoy. Este ADR no pone un tope a esas escrituras; la nota de T2-94 lo propone como otra tarea.
- **Hay una excepción a dos textos escritos.** REQ-ACC-019 dice que el intento «queda en la auditoría», y `plan/decisiones.md`, que el rechazo queda auditado antes de contestar. Acá, si no se pudo registrar, queda solo en el log. Lo precisa una fila nueva de decisiones. Cambiar el requisito es de Lorenzo y va en otra PR; sin esa precisión T2-81 no lo pasa a `hecho`.
- **Lo que sigue sin verse:** que el módulo no llame a la función, o que se equivoque a la vez en que el dato está publicado y en que el usuario no es vinculado. Lo primero lo cubren los tests de cada ruta. Lo segundo pediría registrar lo publicado que lee cualquiera: mucho más volumen y más datos de personas ajenas a la regla (Ley 25.326, art. 4). No se propone.
- **Crece el volumen por la regla 3.** Como ejemplo, no como medida: 50 vinculados con una consulta por minuto durante 8 horas son 24.000 registros por día, menos de 1 por segundo y unos 22 MB con los 920 bytes de arriba. Un listado pesa más. Nada de eso se borra.
- **El máximo en curso no limita cuántas consultas hace un usuario en el día.** Uno que repita pedidos, de a uno, agrega registros que no se borran. Cada registro dice de quién es; un tope por hora se suma si hace falta. Con varios procesos de la API, el máximo se multiplica.
- **Un solo registro mal formado deja incompleto para siempre todo informe que cubra su período.** `auditar()` lo evita por el camino normal, no contra un INSERT directo de quien tenga la credencial. Por la misma vía se puede agregar una consulta falsa: la cadena prueba que un registro no se cambió, no que sea cierto.
- **Una consulta de la CNRT a un dato no publicado deja dos registros:** el del plugin y este. Es aceptable: responden preguntas distintas.
- **El historial de cada módulo también los trae** si no se filtra por acción. Hoy solo lo usa bienes, con filtro.
- Volver atrás en el puerto es barato. En los campos no: lo registrado queda así.
- **Cuándo revisar** (y mirar la opción D): si estas consultas pasan de 50 por segundo en forma sostenida, cerca de un quinto de la peor vuelta medida, o si la espera de la cabeza lleva una escritura a más de 300 ms en el p95. El volumen real no se conoce; hay que medirlo con T2-20 en uso.
