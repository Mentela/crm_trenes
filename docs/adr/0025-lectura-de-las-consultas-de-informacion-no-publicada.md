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

**Sirven para comparar los casos, no como capacidad de producción:** la base estaba en la misma máquina. Con la base en otra, cada ida y vuelta por la red se suma al tiempo con la cabeza tomada.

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

Una función nueva, `auditarConsultaNoPublicada`, con la acción propia **`consulta-no-publicada`**. Valida los campos antes de tomar la cabeza y no acepta otros. `auditarConsulta` queda como está, para la CNRT.

| Campo | Qué es |
| --- | --- |
| `esquema` | `1`. Si los campos cambian, sube, y el puerto sabe leer los dos |
| `empresaDelUsuario` | La empresa de quien consulta, tomada de su token, en ese momento |
| `resultado` | `permitida` o `rechazada` |
| `datos` | Uno por cada dato no publicado que se entregó o se rechazó, con los campos que siguen |
| `datos[].recurso` | `<modulo>.<entidad>/<id>` |
| `datos[].empresa` | La dueña del dato, como el `empresa_id` de las tablas |
| `datos[].linea` | La línea, o `null` si rige en toda la concesión |
| `datos[].tipoDeDato` | Lista cerrada: `capacidad`, `programacion`, `restriccion`, `criterios`, `procedimiento` o `convenio-modelo` |
| `datos[].periodo` | `desde` y `hasta` (este puede faltar), o `null` si el dato no tiene período |
| `datos[].version` | El número de versión, o `null` si no tiene |
| `datos[].publicado` | Si estaba publicado para el módulo en ese momento |

El actor, el recurso y la hora ya los guarda el registro. La hora la pone la base.

- **Hay dos empresas y hacen falta las dos.** El pedido de T2-94 dice «empresa». La del dato filtra quién puede ver el informe. La del usuario dice si era de una vinculada: acceso no sabe a qué empresa pertenece cada usuario, y mirarlo hoy en Keycloak no dice dónde estaba ese día.
- **No se guarda si el usuario era vinculado.** Lo calcula acceso con su historial, a la fecha de la consulta (T2-96): una vigencia se puede corregir y el registro no.
- **`publicado` es lo que creyó el módulo.** El informe compara la hora de la consulta con la de la publicación. Si no coinciden, es una alerta.
- **Se registra** toda entrega de un dato no publicado y todo rechazo de uno que existe, también cuando la respuesta es 404. **No se registra** un id que no existe, ni un listado que no mostró nada sin publicar. Tampoco el 403 por rol que da el plugin antes de llegar al módulo (`plataforma/identidad/src/plugin.ts`, línea 187): ahí todavía no se sabe qué dato era.

### 2. Qué devuelve el puerto

- **Recibe** el período y, como mínimo, una lista de usuarios o de empresas de usuario (vale cualquiera de las dos), la empresa dueña del dato y las líneas que puede ver quien pide. Sin alguna de esas listas, es un error y no «todas». Va por páginas con tope, como el historial.
- **Devuelve** una fila por dato: secuencia, hora, actor y los campos de la tabla. Un dato de toda la concesión sale solo para quien no está restringido a algunas líneas, como en `condicionDeAlcanceDeVersiones` de acceso.
- **Nunca devuelve** huellas, `antes` y `despues` crudos, ni registros con otra acción. Si un registro no cumple el esquema, falla y dice su secuencia: saltearlo daría un informe vacío que no es cierto.
- La base suma un índice parcial por hora, solo para esta acción. El que hay por actor (`0001-registro.sql`, línea 32) sirve para buscar por usuario, no por empresa.

### 3. Quién lee y con qué permisos

- **En la aplicación, solo el informe de acceso.** El puerto sale por un punto de entrada propio del paquete, lo arma `apps/api/src/composicion.ts` y se lo pasa a acceso (ADR 0009, punto 2). Un test falla si otro paquete lo importa: `pnpm limites` no lo frena, porque todo módulo puede importar la plataforma.
- **La persona** tiene el rol `concesionario`, es de la empresa concesionaria, tiene esa línea en su alcance y no es vinculada, tampoco por designación. Lo exige acceso (T2-96), y cada lectura del informe se audita con `auditarConsulta`.
- **En la base no hay un rol ni un permiso nuevo** (ADR 0011 y 0018). El puerto usa `crm_app`, que ya tiene SELECT sobre todo `auditoria.registro` (`0003-dueno-propio.sql`, línea 130). `crm_worker` lo hereda. **Por eso el límite lo pone el código, no la base,** igual que con `historialDelModulo`. Una función `SECURITY DEFINER` no agregaría nada mientras `crm_app` conserve ese SELECT, y quitárselo toca el historial y la verificación: sería otro ADR.

### 4. Datos personales (Ley 25.326)

- **Salen** el identificador interno del usuario, su empresa, qué consultó, cuándo y el resultado. **No salen** nombre, correo, IP, `traceId`, URL ni texto libre: no se guardan en estos registros. Si el informe muestra un nombre, lo busca aparte.
- **Finalidad (art. 4):** solo controlar el acceso anticipado del contrato 7.2.10.2. No sirve para medir cómo trabaja una persona. Por eso no hay una consulta sin período ni sin usuarios o empresas.
- **Seguridad (art. 9):** un solo lector, cada lectura auditada y sin huellas, que permitirían confirmar un dato probando valores.
- **Conservación:** quedan con la auditoría, toda la concesión y 10 años más (contrato 24.3.3 y 7.2.9.1). El art. 4 pide destruir el dato que ya no hace falta, y la cadena no permite borrar. «Interpretación: validar con el asesor».

### 5. Cómo se cuida la cabeza de la cadena

1. **Una transacción propia y corta, con nada más adentro.** Primero se lee el dato, después se audita y se confirma, y recién ahí se responde. Con un rechazo es igual: se confirma antes del 403 o el 404. Se llama con la conexión y no con una transacción abierta, porque `enTransaccion` la reusaría (`plataforma/db/src/pool.ts`, líneas 37 a 43) y el registro se perdería al revertir. La función rechaza una transacción.
2. **Un registro por pedido, no por fila.** Por eso `datos` es una lista. El tope es el de la página del listado.
3. **La espera tiene un tope de 5 s,** el de bienes (`modulos/bienes/src/aplicacion/reclamos.ts`, línea 348). Si vence, responde 503 `auditoria-ocupada` con `Retry-After`, como T1-363, y **no entrega el dato**. Sin tope, 10 lecturas en espera ocuparían las 10 conexiones de la API (`apps/api/src/arranque.ts`, línea 191).
4. **Ninguna pantalla repite sola estas consultas,** como en el ADR 0024.
5. **No se agrupan lecturas repetidas** en un solo registro: se perdería cuándo fue cada una, que es lo que pide el requisito.

## Consecuencias

- **Cambian tareas ya escritas.** Lo hace una PR de plan si esto se acepta:
  - T2-07, T2-92, T2-20 y T2-81 dicen `auditarConsulta`; pasan a `auditarConsultaNoPublicada`.
  - T2-95 hace la función y el puerto. T2-92 tiene que depender de T2-95, no solo de T2-94.
  - T2-07 se hace en paralelo. Si entra antes, sus consultas quedan con la forma vieja y el puerto no las lee: se cambian antes de producción, que es cuando el registro pasa a valer.
- **Una consulta de la CNRT a un dato no publicado deja dos registros:** el del plugin y este. Es aceptable: responden preguntas distintas.
- **El historial de cada módulo también los trae** si se piden sus recursos sin filtrar por acción. Hoy solo lo usa bienes, con filtro. Quien lo use en tráfico o boletines tiene que elegir las acciones.
- **Quien puede insertar en la auditoría puede agregar una consulta falsa,** como cualquier otro registro. La cadena prueba que no se cambió, no que sea cierta.
- **Un usuario puede repetir pedidos rechazados y ocupar la cabeza.** El tope de espera protege a los demás, pero no hay un límite por usuario. Si pasa, se suma uno.
- **Una lectura `permitida` dice que la API la entregó,** no que la persona la recibió.
- Volver atrás en el puerto es barato. En los campos no: lo registrado queda así.
- **Cuándo revisar** (y mirar la opción D): si estas consultas pasan de 50 por segundo en forma sostenida, cerca de un quinto de la peor vuelta medida, o si la espera de la cabeza lleva una escritura a más de 300 ms en el p95. El volumen real no se conoce; hay que medirlo con T2-20 en uso.
