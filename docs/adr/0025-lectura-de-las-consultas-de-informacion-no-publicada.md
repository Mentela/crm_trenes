# 0025. Qué guarda cada consulta de información no publicada y quién lee las de todos los módulos

Estado: Propuesta · Fecha: 2026-12-30 · Decide: la sesión de revisión, por delegación (ADR 0022): no reemplaza a otro ADR ni cambia los controles · Origen: T2-94 · Aplica: T2-95, y después T2-07, T2-92, T2-96, T2-20 y T2-81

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

**La A.** El detalle es parte de la propuesta.

### 1. Qué guarda cada consulta

Una función nueva, `auditarConsultaNoPublicada`, con la acción propia **`consulta-no-publicada`**. Valida los campos antes de tomar la cabeza y no acepta otros. **`auditar()` rechaza esa acción:** hoy `accion` es texto libre (`auditar.ts`, línea 11), y así solo la función propia la escribe. `auditarConsulta` queda como está, para la CNRT.

| Campo | Qué es |
| --- | --- |
| `esquema` | `1`. Si los campos cambian, sube, y el puerto sabe leer los dos |
| `empresaDelUsuario` | La empresa de quien consulta, tomada de su token, en ese momento |
| `resultado` | `permitida` o `rechazada` |
| `datos` | Uno por cada dato que se entregó o se rechazó, con los campos que siguen. Nunca vacío |
| `datos[].recurso` | `<modulo>.<entidad>/<id>` |
| `datos[].empresa` | La dueña del dato, como el `empresa_id` de las tablas |
| `datos[].linea` | La línea, o `null` si rige en toda la concesión |
| `datos[].ramal` | El ramal, o `null` si rige en toda la línea. Un dato de varios ramales lleva una entrada por ramal |
| `datos[].tipoDeDato` | Lista cerrada: `capacidad`, `programacion`, `restriccion` (solo futura), `criterios`, `procedimiento` o `convenio-modelo` |
| `datos[].periodo` | `desde` y `hasta` (este puede faltar), o `null` si el dato no tiene período |
| `datos[].version` | El número de versión, o `null` si no tiene |
| `datos[].cambiadoEn` | Cuándo se creó esa versión o, si no tiene versiones, cuándo cambió el dato por última vez |
| `datos[].publicado` | Si el módulo lo creía publicado en ese momento |

El actor, el recurso y la hora ya los guarda el registro. La hora la pone la base.

**Qué se registra:**

1. Toda entrega de un dato **no publicado**, a quien sea.
2. Todo rechazo de un dato no publicado que existe, también si la respuesta es 404.
3. **Toda entrega a un vinculado de un dato de estos tipos que el módulo cree publicado,** con `publicado: true`.

**No se registra** un id que no existe, un listado que no mostró nada de lo anterior, ni el 403 por rol que da el plugin antes de llegar al módulo (`plataforma/identidad/src/plugin.ts`, línea 187): ahí todavía no se sabe qué dato era.

**Por qué estos campos y esta regla:**

- **El error peligroso es que un módulo crea publicado algo que no lo está.** Sin la regla 3 ese error no deja registro y el informe sale vacío. Con ella, acceso calcula por su cuenta si estaba publicado, con las publicaciones que conoce, y alerta si no lo estaba o si no coincide con `publicado`.
- **`cambiadoEn` hace falta para ese cálculo.** Lo cambiado después de publicar queda sin publicar hasta la publicación siguiente (T2-93), y el evento de la publicación no dice qué versión cubre. Con la hora de la consulta sola, una versión nueva parecería publicada.
- **Lo que sigue sin verse:** que el módulo no llame a la función, o que se equivoque a la vez en que el dato está publicado y en que el usuario no es vinculado. Lo primero lo cubren los tests de cada ruta. Lo segundo pediría registrar lo publicado que lee cualquiera: mucho más volumen y más datos de personas ajenas a la regla (Ley 25.326, art. 4). No se propone.
- **Hay dos empresas y hacen falta las dos.** La del dato filtra quién puede ver el informe. La del usuario dice si era de una vinculada: acceso no sabe a qué empresa pertenece cada usuario, y mirarlo hoy en Keycloak no dice dónde estaba ese día.
- **No se guarda si el usuario era vinculado.** Lo calcula acceso con su historial, a la fecha de la consulta (T2-96): una vigencia se puede corregir y el registro no.

### 2. Qué devuelve el puerto

- **Recibe** el período; una lista de usuarios o de empresas de usuario (vale cualquiera de las dos); y el alcance de quien pide: **empresas, líneas y ramales**, como `Alcance` (`plataforma/identidad/src/permisos.ts`). Si falta algo, es un error y no «todas».
- **Aplica el alcance como `dentroDeAlcance`, dato por dato.** Quien está restringido a algunas líneas no ve un dato sin línea, y quien está restringido a algunos ramales no ve uno sin ramal. Como eso deja cosas afuera, el informe dice qué alcance cubre.
- **Primero valida y después filtra.** Lee todas las filas de la acción y del período, valida el esquema de cada una y recién ahí filtra por usuario, empresa y alcance. Si filtrara antes por el contenido, un registro mal formado desaparecería sin aviso.
- **Un registro ilegible no frena ni se calla.** El resultado sale marcado **incompleto**, con la secuencia y la hora de cada ilegible y nada más, porque no se sabe de qué empresa o línea es. Un informe incompleto nunca se muestra como «vacío». La marca queda para siempre: el registro no se puede corregir.
- **Devuelve** una fila por dato: secuencia, hora, actor y los campos de la tabla. Va por páginas con tope sobre las filas leídas, así que una página puede venir vacía y tener siguiente. El informe es completo recién con la última.
- **Nunca devuelve** huellas, `antes` y `despues` crudos, ni registros con otra acción.
- La base suma un índice parcial por hora, solo para esta acción. El que hay por actor (`0001-registro.sql`, línea 32) sirve para buscar por usuario, no para leer el período entero.

### 3. Quién lee y con qué permisos

- **En la aplicación, solo el informe de acceso.** El puerto sale por un punto de entrada propio del paquete, lo arma `apps/api/src/composicion.ts` y se lo pasa a acceso (ADR 0009, punto 2). Un test falla si otro paquete lo importa: `pnpm limites` no lo frena, porque todo módulo puede importar la plataforma.
- **La persona** tiene el rol `concesionario`, es de la empresa concesionaria y no es vinculada, tampoco por designación. Ve solo lo de su alcance. Lo exige acceso (T2-96), y cada lectura del informe se audita con `auditarConsulta`.
- **En la base no hay un rol ni un permiso nuevo** (ADR 0011 y 0018). El puerto usa `crm_app`, que ya tiene SELECT sobre todo `auditoria.registro` (`0003-dueno-propio.sql`, línea 130). `crm_worker` lo hereda. **Por eso el límite lo pone el código, no la base,** igual que con `historialDelModulo`. Una función `SECURITY DEFINER` no agregaría nada mientras `crm_app` conserve ese SELECT, y quitárselo toca el historial y la verificación: sería otro ADR.

### 4. Datos personales (Ley 25.326)

- **Por el puerto salen** el identificador interno del usuario, su empresa, qué consultó, cuándo y el resultado. **No salen** nombre, correo, IP, `traceId`, URL ni texto libre: no se guardan en estos registros. Si el informe muestra un nombre, lo busca aparte.
- **La exportación completa es la otra salida, y los entrega enteros.** La auditoría va siempre completa y con huellas, se pidan o no los datos reservados, para que quien recibe pueda recalcular la cadena (ADR 0015 y 0016; `apps/worker/src/exportacion/exportacionCompleta.ts`). No pasa por el puerto ni por sus filtros. La pide alguien de la concesionaria con el rol `administracion`, la aprueba otra persona, y es el paquete de la entrega final (técnico 9.2.6). Quien lo reciba sabrá qué leyó cada usuario, por su identificador.
- **Finalidad (art. 4):** solo controlar el acceso anticipado del contrato 7.2.10.2. No sirve para medir cómo trabaja una persona. Por eso el puerto no acepta un pedido sin período ni sin usuarios o empresas.
- **Seguridad (art. 9):** en la aplicación, un solo lector, cada lectura auditada y sin huellas. La exportación tiene sus propios controles: dos personas y cada paso auditado.
- **Conservación:** quedan con la auditoría, toda la concesión y 10 años más (contrato 24.3.3 y 7.2.9.1). El art. 4 pide destruir el dato que ya no hace falta, y la cadena no permite borrar. «Interpretación: validar con el asesor».

### 5. Cómo se cuida la cabeza de la cadena

1. **Una transacción propia y corta, con nada más adentro.** Primero se lee el dato, después se audita y se confirma, y recién ahí se responde. Con un rechazo es igual. La función recibe la conexión y rechaza una transacción abierta: `enTransaccion` la reusaría (`plataforma/db/src/pool.ts`, líneas 37 a 43) y el registro se perdería al revertir.
2. **Un registro por pedido, no por fila.** Por eso `datos` es una lista. El tope es el de la página del listado.
3. **La espera de la cabeza tiene un tope de 1 s,** bien por debajo de los 5 s que cualquier pedido espera una conexión (`connectionTimeoutMillis`, `apps/api/src/arranque.ts`, línea 191). Ese tope solo acorta la espera propia: no protege a los demás.
4. **A los demás los protege un máximo en curso: 3 por proceso y 1 por usuario.** El pool es de 10, así que por proceso quedan al menos 7 conexiones que estas consultas no retienen mientras esperan la cabeza. El pedido toma su lugar **antes de pedir una conexión y de buscar el dato**, y lo espera en memoria hasta 1 s. Si no lo consigue, responde 503 `auditoria-ocupada`, o 429 si el lugar ocupado es el del propio usuario, con `Retry-After`. Como todavía no se buscó nada, la respuesta es la misma exista o no el dato. La cuenta es por proceso, como los topes de subidas (`apps/api/src/limiteDeSubidasDeLaConstatacion.ts`).
5. **Ninguna pantalla repite sola estas consultas,** como en el ADR 0024.
6. **No se agrupan lecturas repetidas** en un solo registro: se perdería cuándo fue cada una, que es lo que pide el requisito.

Los valores de 1 s, 3 y 1 son una propuesta, no salen de una medición. T2-95 los prueba con la cabeza tomada.

### 6. Qué pasa si no se puede auditar

- **Una entrega no sale:** 503 `auditoria-ocupada` con `Retry-After`, como T1-363, y sin el dato. No revela nada, porque quien pide podía leerlo.
- **Un rechazo contesta lo mismo que hoy:** donde es 404 sigue 404, igual que con un id que no existe, y donde es 403 sigue 403. Un 503 solo para los ids que existen le confirmaría a cualquiera que hay un borrador.
- **El rechazo sin registro deja en el log un error con código propio, la ruta y el `traceId`,** para poder contarlos y avisar. No se inventa un registro después. El informe sigue siendo cierto sobre lo entregado, que es la infracción, pero le puede faltar un intento.

## Puntos a decidir por la sesión de revisión

1. **Un rechazo que no se pudo auditar.** Chocan dos exigencias: que el rechazo quede auditado antes de contestar, y que la respuesta no diga si el dato existe.
   - **Recomendación:** lo del punto 6. Se cumple siempre la segunda, y la primera salvo que la auditoría falle.
   - **Alternativa:** auditar también los ids que no existen y dar 503 en los dos casos. Cumple las dos, pero cualquiera llena la cadena con ids inventados, que además son texto escrito por el usuario.
   - **Lo que queda con la recomendación:** el 404 de algo que existe puede tardar hasta 1 s más que el de algo que no. Se acepta porque los ids son al azar (`plataforma/nucleo/src/ids.ts`) y la respuesta no trae contenido.
2. **Un vinculado pide algo publicado y la auditoría está ocupada.**
   - **Recomendación:** 503, como cualquier otra entrega. Entregarlo sin registro reabre el hueco que cierra la regla 3. Una restricción que ya rige no entra en estos tipos, así que su lectura no depende de esto.
   - **Alternativa:** entregarlo y dejarlo en el log.
3. **Qué leyó cada persona queda en claro en la cadena y en la exportación.**
   - **Recomendación:** aceptarlo. Es la prueba de una infracción de 5.000 UP, y el actor ya va en todo registro.
   - **Alternativa:** guardar en la cadena un compromiso con sal, como T1-501, y el detalle en una tabla reservada. Ese detalle no saldría en una exportación sin reservados y se podría destruir. Pero el puerto leería dos fuentes y, borrado el detalle, la consulta ya no se prueba.
   - **Se decide antes de registrar:** lo escrito en claro no se puede quitar.

## Consecuencias

- **Cambian tareas ya escritas.** Lo hace una PR de plan si esto se acepta; la lista está en la nota de T2-94. T2-07 se hizo en paralelo: si entra antes, sus consultas quedan con la forma vieja y el puerto no las lee. Se cambian antes de producción, que es cuando el registro pasa a valer.
- **Crece el volumen por la regla 3.** Cada lectura de capacidad o programación de un vinculado suma un registro. Como ejemplo, no como medida: 50 vinculados con una consulta por minuto durante 8 horas son 24.000 registros por día, menos de 1 por segundo y unos 22 MB con los 920 bytes de arriba. Un listado pesa más. Nada de eso se borra.
- **La exportación completa se lleva el historial de lectura de cada usuario,** también la que se pide sin datos reservados. Lo decide el punto 3.
- **Un solo registro mal formado deja incompleto para siempre todo informe que cubra su período.** `auditar()` lo evita por el camino normal, no contra un INSERT directo de quien tenga la credencial. Por la misma vía se puede agregar una consulta falsa: la cadena prueba que un registro no se cambió, no que sea cierto.
- **El máximo en curso no limita cuántas consultas hace un usuario en el día.** Uno que repita pedidos, de a uno, agrega registros que no se borran. Cada registro dice de quién es; un tope por hora se suma si hace falta. Con varios procesos de la API, el máximo se multiplica.
- **Con la auditoría trabada, estas lecturas dan 503,** también las de quien trabaja en la concesionaria. Las demás escrituras auditadas esperan como hoy: este ADR no les pone un tope.
- **Una consulta de la CNRT a un dato no publicado deja dos registros:** el del plugin y este. Es aceptable: responden preguntas distintas.
- **El historial de cada módulo también los trae** si se piden sus recursos sin filtrar por acción. Hoy solo lo usa bienes, con filtro. Quien lo use en tráfico o boletines tiene que elegir las acciones.
- **Una lectura `permitida` dice que la API la entregó,** no que la persona la recibió.
- Volver atrás en el puerto es barato. En los campos no: lo registrado queda así.
- **Cuándo revisar** (y mirar la opción D): si estas consultas pasan de 50 por segundo en forma sostenida, cerca de un quinto de la peor vuelta medida, o si la espera de la cabeza lleva una escritura a más de 300 ms en el p95. El volumen real no se conoce; hay que medirlo con T2-20 en uso.
