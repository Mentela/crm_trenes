# @crm/auditoria

Registro de auditoría encadenado e inalterable de la plataforma (REQ-PLA-003; técnico 9.1.4 y 9.2.5; contrato 7.2.9.1). Esquema `auditoria`, de `crm_auditoria` (ADR 0011); la aplicación (`crm_app`) solo inserta y lee el registro y ejecuta `tomar_cabeza()` y `asegurar_particiones_siguientes()`. `crear_particiones(desde, meses)` es solo del dueño (migraciones y tests, T1-94).

## Entradas

- `auditar(db, entrada)` y `auditarConsulta(db, consulta)`: agregan un registro al final de la cadena, en la transacción del llamador.
- `verificarCadena(db)` y `anclarCabeza(db)`: recorren la cadena y publican fuera de la base la huella del último registro que el historial no depura (ver «Qué se ancla»).
- `comprobarRegistro(db, { secuencia, huella }, { anclajes? })`: comprueba un registro de la cadena y, si coincide, devuelve su contenido (ver abajo). **De uso interno** (las actas del ADR 0017, D): no se expone a una autoridad ni a un tercero.
- `verificarParaTerceros(db, usuario, { hasta? }, { anclajes?, lote?, plazo? })`: la verificación de la cadena para terceros, solo con el estado, con el rol `cnrt`, auditada y con tope de llamadas (ver «Verificación para terceros»).
- `historialDelModulo(modulo)`: la lectura del historial de un conjunto de recursos del módulo, atada a él (ver abajo).
- `asegurarParticiones(db)`: particiones mensuales por adelantado, las del mes actual de la base (UTC) y los 12 siguientes; la aplicación no elige desde cuándo ni cuántas.

## Qué se ancla

`anclarCabeza(db, publicar, { anclajes? })` verifica toda la cadena y publica `{ secuencia, huella }` del **último registro que `historialDelModulo` no depura para ninguna autoridad** (T1-213; Ley 25.326, art. 4 y 5; técnico 9.1.4 y 9.2.5):

- Si la cabeza no se depura, es la cabeza, igual que antes.
- Si la cabeza es un pedido de una autoridad con `motivo` o `solicitante` en `antes` o `despues` (lo que el historial le quita a cualquier otra autoridad: `seDepuraParaAlgunaAutoridad()`), se saltea, y también los depurados que la preceden, hasta el primer registro que no se depura. Si no hay ninguno, se ancla el génesis (`{ secuencia: 0, huella: GENESIS }`), que no dice nada.
- **Por qué**: el historial no entrega ninguna huella (ver «Historial de recursos desde un módulo»), así que las únicas que salen del sistema son las anclas. La huella de un registro depurado es SHA-256 sin sal sobre un contenido que el historial entrega casi entero: con ella y la huella anterior, un `motivo` previsible se confirma probando valores. Anclar ese registro devolvería, por la CNRT o por quien reciba el ancla, lo que el historial ya no entrega.
- **Qué no cambia**: el ancla sigue siendo `{ secuencia, huella }` de un registro de la cadena, con la misma huella. `verificarCadena()`, `comprobarRegistro()` y `verificarParaTerceros()` la usan igual que antes. Lo que va después del registro anclado queda verificado pero sin anclar hasta el ancla siguiente: un final recortado después de él lo delata el próximo ancla, no este.

### Dos anclas con un registro depurado entre medio

Saltear la cabeza depurada no cierra todo. Sean dos anclas, `A` (o el génesis, que es público) y `B`, con un registro depurado `N` entre medio (`A < N ≤ B`; `B` no es `N`, pero puede ser `N+1`). Quien tenga las dos anclas y, por el historial, el contenido de **todos** los registros de `A+1` a `B` (salvo `motivo` y `solicitante` de `N`) puede probar motivos para `N`: calcula huella(`A+1`) … huella(`B`) con cada candidato y compara con el ancla `B`. Con un motivo previsible (una lista corta de causas), lo confirma.

Evaluación (T1-213):

- **Hace falta ver todos los registros intermedios.** Una sola huella o un registro que falta entre `A` y `B` corta el cálculo: SHA-256 no se invierte. El historial entrega solo registros de recursos de **un** módulo y **una** empresa, de los ramales pedidos; la cadena es una sola para todos los módulos, empresas y ramales, y lleva también los registros de consultas (`auditarConsulta`), los de la verificación para terceros (`auditoria.cadena`) y los de exportaciones. Entre dos anclas diarias hay, en la operación normal, registros que ningún historial le entrega a quien recibe las anclas.
- **Queda expuesto** un tramo sin otra actividad: por ejemplo, la cadena recién empezada (de génesis al primer ancla) o un período en que los únicos registros fueron de los recursos que se exportan a esa autoridad. Ahí, quien reciba las anclas (la CNRT) y además el historial de esos recursos podría confirmar el motivo de un pedido de **otra** autoridad.
- **Mitigación sin cambiar qué se publica**: la composición publica las anclas solo a quien las verifica (el almacenamiento con bloqueo de objetos y la CNRT) y no las agrega a exportaciones ni a historiales; un historial para una autoridad no incluye anclas.
- **Cerrarlo del todo** exige que la huella de cada registro dependa de algo que el historial nunca entrega (sal o HMAC por registro, o un registro con un secreto aleatorio antes de cada ancla). Eso cambia la huella o lo que verifica la CNRT: es una decisión de arquitectura y no se toma acá (CLAUDE.md). Queda como seguimiento: ADR a proponer.

## Comprobar un registro desde un módulo

Un módulo no lee `auditoria.registro` (nunca tablas de otro esquema; lo verifica `pnpm limites`). Para dejar algo encadenado y comprobarlo después (por ejemplo la huella de un acta y la de su comunicación fehaciente, ADR 0017 opción D):

1. En la transacción del caso de uso, `const { secuencia, huella } = await auditar(trx, { actor, accion, recurso, despues })`, y se guardan `secuencia` y `huella` en la tabla propia del módulo.
2. Más tarde, `await comprobarRegistro(db, { secuencia, huella }, { anclajes })`, con los anclajes publicados por `anclarCabeza()` si los hay.

Lee en una foto consistente (REPEATABLE READ, o la transacción del llamador si `db` ya lo es) con el SELECT que `crm_app` ya tiene; no escribe nada. Recorre la cadena desde el génesis, o desde el último anclaje que no sea posterior al registro (que tiene que seguir con la huella publicada), hasta el registro y, si hay un anclaje posterior, hasta el primero de ellos. Devuelve, sin lanzar por un registro alterado:

| `estado` | Cuándo | Trae |
| --- | --- | --- |
| `coincide` | El contenido da la huella, que es la guardada; los enlaces y los anclajes del tramo coinciden | `registro` (actor, acción, recurso, `antes`, `despues`, `registradoEn`, huellas) |
| `huella-distinta` | El contenido ya no da su huella, o su huella no es la que guardó el módulo | `secuencia`, `huella` (la que la base tiene hoy) y `motivo`, sin el contenido |
| `no-existe` | No hay registro con esa secuencia | `secuencia` |
| `cadena-rota` | Un registro anterior alterado, borrado o repetido, el enlace del registro roto, un anclaje que no coincide o un anclaje posterior al final de la cadena | `secuencia`, `huella` (la que la base tiene hoy) y `primerError` (`secuencia`, `motivo`), sin el contenido |

El contenido (`antes`, `despues`, actor, recurso) sale solo con `coincide` (técnico 9.1.4 y 9.2.5, T1-200): lo que la cadena ya no respalda no se presenta como registro de la auditoría, y el tipo no deja leer un `registro` sin mirar el estado. Una secuencia, huella o anclaje mal formado, o un `lote` que no es un entero seguro ≥ 1 (también en `verificarCadena()` y `anclarCabeza()`), es un error de uso y lanza. Mismo límite que `verificarCadena()`: si el dueño de las tablas reescribe la cadena desde el registro y también lo que guardó el módulo, contra la base sola coincide; lo delata un anclaje publicado posterior al registro.

## Verificación para terceros

Es la única vía para que la CNRT acredite la integridad de la cadena (T1-212; técnico 9.1.4, 9.2.5 y 10.2): `historialDelModulo` no entrega huellas y `comprobarRegistro` es interno (devuelve el contenido, no audita y dice si una huella candidata coincide, así que serviría de oráculo).

```ts
const resultado = await verificarParaTerceros(db, request.usuario, { hasta: 1200 }, { anclajes: publicados });
// { estado: "integra", hasta: 1200 }
// { estado: "rota", hasta: 1200, primerError: { secuencia: 815, motivo: "contenido-alterado" } }
// { estado: "no-existe", hasta: 1200 }  (la cadena todavía no llega)
```

- **Solo el estado** (Ley 25.326, art. 4 y 5): nunca `antes`, `despues`, actor, recurso, `huella` ni `huellaAnterior` de un registro. `motivo` es uno de `contenido-alterado`, `enlace-roto`, `secuencia-irregular`, `anclaje-distinto` y `cadena-recortada`. Sin `hasta`, verifica hasta la última secuencia confirmada al empezar. El motivo sale del código de `problemaConCodigoDe()` (`cadena.ts`, vocabulario cerrado), nunca del texto del motivo detallado, con un `switch` exhaustivo: `contenido-alterado` → `contenido-alterado`; `enlace` → `enlace-roto`; `repetido`, `faltante` y `tiempo-retrocede` → `secuencia-irregular`. Un `registrado_en` que retrocede es un registro fuera del orden de la cadena (contrato 7.2.9.1 y técnico 9.2.5: el orden es el del tiempo), por eso va con los repetidos y los faltantes y no como `enlace-roto` (T1-256).
- **No es un oráculo**: el pedido solo admite `hasta` (entero ≥ 1). A un usuario con el rol, cualquier otra propiedad (una huella candidata, una `autoridad`, anclajes) se le rechaza con `verificacion-invalida` (422) sin leer ni auditar. **El cuerpo se valida solo con el rol `cnrt`, y antes de la base** (T1-256): con el rol, un cuerpo inválido da 422 sin ninguna sentencia (ni la transacción, ni el candado, ni la cuenta), sin auditar y sin contar para el tope, aunque el usuario ya esté en el tope (422, no 429). Sin el rol, el cuerpo no se valida: el pedido sigue como uno válido y da 429 pasado el tope o el 403 auditado que cuenta para el tope, cualquiera sea el cuerpo. Así un usuario sin el rol no consigue un 422 sin auditar. Los `anclajes` son los publicados por `anclarCabeza()` y los pone la composición, nunca el pedido.
- **Rol y autoridad**: exige el rol `cnrt` de `request.usuario` (`UsuarioQueVerifica`: `id`, `empresa`, `roles`; estructural, sin depender de `@crm/identidad`). Sin el rol, `prohibido` (403) sin leer la cadena. La autoridad que se audita son los roles y la empresa de ese usuario; el actor es `usuario:<id>`.
- **Auditada, con el intento antes de leer** (T1-269): todas las acciones van con recurso `auditoria.cadena` y la autoridad.
  - El **intento** (`verificar-cadena-iniciada`, detalle `{ autoridad }`, sin datos de la cadena ni el `hasta` pedido) se registra en una primera transacción corta, con el candado del tope, y se confirma **antes de leer la cadena**: desde ahí el pedido cuenta para el tope aunque el recorrido se corte, falle o el proceso caiga.
  - El **resultado** (`verificar-cadena`, con la autoridad, `hasta`, el resultado e `intento`: la secuencia del intento) se registra en la misma transacción que la lectura.
  - El **corte** (`verificar-cadena-cortada`, `{ autoridad, motivo: "tiempo agotado", intento }`, sin secuencias verificadas, huellas ni el `hasta` pedido) se registra en una transacción corta aparte, sin candado y sin volver a contar.
  - El rechazo (`verificar-cadena-rechazada`, con el motivo) y el 429 (`verificar-cadena-limitada`) se registran en la primera transacción, que se confirma antes de lanzar.
  - Si registrar el resultado o el corte falla, se lanza ese fallo; el intento ya cuenta.
- **Plazo y corte** (T1-269): `plazo` es un `AbortSignal` que pone la composición, nunca el pedido (que sigue siendo `{ hasta? }`); va en `OpcionesDeVerificacionParaTerceros`, que extiende las de `verificarCadena` sin cambiarlas. El recorrido lo revisa antes de cada lote (también el primero): abortado, deja de leer, la transacción del recorrido se revierte, se registra el corte y la llamada da `verificacion-cortada` (503, `application/problem+json`, sin detalle de la base). No corta una sentencia en curso: un lote lo acota el `statement_timeout` del pool de la composición (T1-257). Un recorrido que termina antes de la próxima revisión devuelve su resultado aunque el plazo venza justo después. Sin plazo, sigue hasta el final. El corte se reconoce por una clase interna del paquete, nunca por un mensaje ni por un SQLSTATE: otros errores de la base durante el recorrido (también un `statement_timeout` de un lote, 57014) se propagan sin registrar el corte, y el intento cuenta igual. No se usa `transaction_timeout`: su FATAL `25P04` termina la sesión y, con el cliente prestado, el evento `error` sin manejar tira el proceso (revisión de la PR #265).
- **Tope**: `TOPE_DE_VERIFICACION_PARA_TERCEROS` (10 llamadas por usuario cada 3600 s, ventana deslizante), contado en la base sobre `auditoria.registro` (índice `registro_actor`) por `usuario.id`, nunca por IP, empresa ni un dato del pedido. Cada pedido cuenta una vez: por su intento o por su rechazo por falta de rol; también cuentan los `verificar-cadena` sin `intento` (los anteriores a T1-269, así la ventana en curso al desplegar no se reinicia). Los resultados (`verificar-cadena` con `intento` y `verificar-cadena-cortada`) no suman. Se controla antes que el rol: pasado el tope, `demasiadas-verificaciones` (429) sin leer la cadena, aunque el actor no tenga el rol. El 429 se audita a lo sumo una vez por ventana: un actor deja como mucho 21 registros por ventana (intento y resultado por pedido, más el 429). Mientras convivan procesos con la versión anterior, su cuenta no suma los intentos nuevos que terminan cortados o con error (ver la tarea T1-269).
- **Serializada por actor, en tres transacciones** (READ COMMITTED), todas en la misma cola del usuario y el mismo turno del proceso, de a una:
  1. La del intento toma `pg_advisory_xact_lock(hashtextextended('auditoria.verificacion-para-terceros/' || id, 0))` (el candado del tope) antes de contar, así pedidos en paralelo del mismo actor no pasan el tope; toma la última secuencia confirmada (hasta donde se verifica sin `hasta`, sin el intento propio) y registra el intento. Al confirmar suelta el candado. Es corta: un 57014 esperando el candado (otro pedido del mismo actor lo retiene más que el `statement_timeout` del pool) se propaga sin intento y sin leer la cadena: el pedido no recorrió nada que contar.
  2. La del recorrido toma otro candado por actor, `auditoria.recorrido-para-terceros/<id>`, que no interviene en el conteo: los recorridos de un mismo usuario siguen corriendo de a uno entre todos los procesos. Quitarlo lo decide una persona (T1-269).
  3. La del corte, si hace falta, sin candado.

  Antes de abrir la primera, cada pedido espera en memoria, sin tomar conexión: detrás del anterior del mismo usuario en este proceso y por un turno de `VERIFICACIONES_SIMULTANEAS_PARA_TERCEROS` (2 por proceso, menor que el `max` del pool). Así pedidos en paralelo, del mismo usuario o de varios, no ocupan todo el pool de la API mientras dura un recorrido. Los candados de la base quedan para pedidos del mismo usuario que llegan a otro proceso.
- **Firma: la conexión raíz.** `db` es un `Kysely`, nunca una `Transaction` (lanza un error de uso): la función abre su propia transacción para que el rollback del pedido no se lleve el registro del rechazo. Quien la llama no tiene que tener una escritura auditada sin confirmar (la cabeza tomada): la función audita en otra conexión y esperaría esa cabeza.
- **Lectura**: en READ COMMITTED, desde el génesis hasta `hasta`; lo confirmado hasta esa secuencia no cambia y lo que otros agregan mientras tanto queda después. Usa solo el SELECT de `crm_app` sobre `auditoria.registro` (no lee `auditoria.cabeza`, que `crm_app` no ve): un final recortado lo delata un anclaje publicado posterior (`cadena-recortada`). Con `hasta` en el final o más allá, y un anclaje publicado posterior a la última secuencia, responde `rota` con `primerError.secuencia` = última + 1 (con la cadena vacía, 1); un anclaje en la última secuencia, con su huella, da íntegra; con `hasta` anterior al final, solo responde por el tramo pedido. Informar última + 1 no contradice que `no-existe` no diga dónde termina la cadena: `no-existe` no la repite porque no aporta, pero la última secuencia ya es pública para quien verifica (un pedido sin `hasta` responde `hasta` = última), así que `cadena-recortada` no entrega nada nuevo y dice dónde empieza lo que falta (decisión de T1-256).
- Montar la ruta en la API es otra tarea: quien la monte pasa `request.usuario`, nunca el cuerpo.

## Historial de recursos desde un módulo

Para incluir el historial de auditoría de sus recursos en algo que entrega (por ejemplo, el expediente de un suceso para la JST: REQ-SUC-017, técnico 8.4.2, contrato 7.6.4.2), un módulo no lee `auditoria.registro`: usa la lectura atada a él.

1. En la composición del módulo, una sola vez: `const historialDeRecursos = historialDelModulo("sucesos")`, con el nombre con el que audita (el de su esquema). El módulo nunca arma una lectura con el nombre de otro; un nombre mal formado lanza. Lo controla `src/historial-usos.test.ts` (corre en `pnpm verificar`): en `modulos/<m>/src`, todo uso de `historialDelModulo` es una llamada con el literal `"<m>"`; otro nombre, una variable, un alias, pasarlo como valor, desestructurarlo (`{ historialDelModulo }`) o leerlo por acceso computado (`auditoria["historialDelModulo"]`) hace fallar el test. Analiza el AST de TypeScript (la API de `typescript` 7 sobre un sistema de archivos virtual), no el texto: un `//` o un `/*` dentro de un string no lo saltean. Revisa `.ts`, `.tsx`, `.mts` y `.cts`. Desde T1-213 también falla ante un nombre que no es un literal (variable, plantilla con sustituciones, concatenación, `String.raw`), un `export *` (o `export * as`) de `@crm/auditoria`, y cualquier uso del espacio de nombres de `@crm/auditoria` (`import * as a`, `await import(...)`, `require(...)`) que no sea `a.<nombre>`: `Object.values(a)`, `Object.entries(a)`, `a[k]`, `{ ...a }`, pasarlo como valor o desestructurarlo con clave computada o con resto. También recorre `apps/` (sin `node_modules` ni salidas de build): ahí no se admite ningún uso de `historialDelModulo`, ni el import, porque `apps/` no tiene módulo propio.
2. En el caso de uso, después de cargar sus recursos y pasar su `exigir`:

```ts
const { registros, siguiente } = await historialDeRecursos(trx, {
  modulo: "sucesos",
  tipo: "suceso", // sin prefijo de módulo: el recurso es `sucesos.suceso/<id>`
  recursos: [{ id: suceso.id, empresa: suceso.empresa, ramal: suceso.ramal }],
  empresa: usuario.empresa,
  ramales: ["C3"], // opcional: sin ramales, todos los de la empresa
  autoridad: "JST", // opcional: sus propios pedidos salen completos
  limite: 500, // opcional: de 1 a LIMITES_DEL_HISTORIAL.registros (1000, el valor por defecto)
  despuesDe: 0, // opcional: el `siguiente` de la página anterior
  acciones: ["cargar-acta", "comunicar-huella"], // opcional: solo esas acciones; sin la lista, todas
});
```

- **Recibe la conexión o la transacción del que llama** y lee con ella (una sola consulta), así queda en la misma foto que el resto de la exportación. Solo lee, con el SELECT que `crm_app` ya tiene; no se audita: lo audita la exportación que lo usa.
- **Módulo y tipo** (CLAUDE.md: un módulo no lee datos de otro): un `modulo` distinto del atado o un `tipo` con prefijo de módulo (`bienes.bien`, `bienes/bien`, cualquier cosa fuera de `[a-z][a-z0-9-]*`) se rechazan con `prohibido` (403) sin tocar la base.
- **Empresa y ramal** (contrato 7.2.10.2): el registro no guarda empresa ni ramal, así que cada recurso viaja con la empresa y el ramal que el módulo leyó de su propia tabla. Se descartan, antes de leer, los de otra `empresa` y los de un ramal fuera de `ramales` (`ramales: []` no ve nada). El contrato del que llama es pasar los datos reales de cada recurso, nunca los del usuario.
- **Pedidos de otra autoridad** (Ley 25.326, art. 4 y 5): un `antes` o `despues` con un `autoridad` de texto es el de un pedido de una autoridad. Si no es la `autoridad` pedida (comparada sin espacios a los lados), o si no se pasa `autoridad`, sale sin `motivo` ni `solicitante` (`CAMPOS_DEL_PEDIDO_DE_AUTORIDAD`) y el registro va marcado `depurado: true`. Un módulo que registra un pedido de una autoridad guarda los datos de quien lo pidió en `solicitante`.
- **Sin huellas** (Ley 25.326, art. 4 y 5): ningún registro sale con `huella` ni `huellaAnterior`, depurado o no, para ninguna autoridad. Son SHA-256 sin sal sobre un contenido que sale casi entero y cada una encadena la anterior: con la huella de cualquier registro posterior a uno depurado (N+1, N+2, en la misma página o en otra) un motivo previsible se confirma calculando huella(N), huella(N+1)… y comparando; ocultar huellas sueltas no alcanza (revisión de la PR #214 sobre `54081e4`, decidido por delegación de Lorenzo el 2026-12-02, sin ADR: es el formato de salida, no el registro). La lectura tampoco consulta otros registros de la cadena (antes buscaba el anterior por `secuencia - 1`, que podía ser de otra empresa). La integridad de la cadena se acredita aparte, con la verificación para terceros que devuelve solo el estado (T1-212). `comprobarRegistro` no sirve para eso: SÍ expone el contenido (con `motivo`, `solicitante` y `huella`), no audita y dice si una huella candidata coincide; es de uso interno y no se expone a una autoridad.
- **Tope y paginación**: hasta `LIMITES_DEL_HISTORIAL.registros` (1000) por página, en orden de `secuencia`; `siguiente` es el `despuesDe` de la página que sigue, o `null`. Hasta `LIMITES_DEL_HISTORIAL.recursos` (1000) recursos por pedido. Un pedido mal formado (empresa vacía, límite fuera de rango, recurso sin id, empresa o ramal, autoridad vacía, `acciones` fuera de formato) es un `ErrorDeDominio` `historial-invalido` (422).
- **Filtro por acciones** (T1-293): `acciones` es para quien solo necesita sus registros encadenados (por ejemplo `cargar-acta` y `comunicar-huella` de un acta) y no tiene por qué leer los demás del recurso (cada `verificar`, que crece sin cota). Va en la consulta (`and accion = any(...)`), no en memoria: la página, el `limite` y el `siguiente` cuentan solo los registros que pasan. La lee el índice `registro_recurso_accion (recurso, accion, secuencia)` (`0006-registro-por-accion.sql`): con 10 000 registros de otra acción y 2 pedidos de un mismo recurso, sin él se descartaban 11 000 filas (298 buffers) y con él se leen 4 buffers. **No reemplaza el alcance**: se aplica además del módulo, el tipo, la empresa y los ramales, y la depuración para otras autoridades no cambia (un registro que sigue a uno depurado sale sin huellas aunque el depurado no pase el filtro). Es una lista de 1 a `LIMITES_DEL_HISTORIAL.acciones` (50) nombres con el formato de las acciones que se auditan (`[a-z][a-z0-9-]*`, hasta `LIMITES_DEL_HISTORIAL.accion`, 100 caracteres); una lista vacía, una acción vacía o de otro formato, o una lista más larga, es `historial-invalido` (422) sin leer la base: pedir nada y recibir todo sería el error más caro, y una acción que no puede existir no da una página vacía silenciosa.
- Cada registro trae `secuencia`, `registradoEn`, `actor`, `accion`, `recurso`, `antes`, `despues` y, si se le quitó algo, `depurado: true`; nunca `huella` ni `huellaAnterior`. El recorte de lo reservado de cada módulo (personas, pedidos de informe, descargos) sigue en el módulo: esta lectura no conoce su dominio.

## Límites de un registro

La cabeza de la cadena (`auditoria.cabeza`) es un lock global: mientras una transacción la tiene, ninguna otra escritura auditada avanza. Por eso `antes` y `despues` se acotan **antes** de tomarla (T0-44):

| Límite | Valor | Dónde se controla | Error |
| --- | --- | --- | --- |
| Niveles de anidamiento por campo (`[]` y `{}` cuentan 1; un escalar, 0) | 32 | `auditar()` (`LIMITES_DE_AUDITORIA.profundidad`) y `auditoria.encadenar()` | `ErrorDeDominio` `auditoria-fuera-de-limite` (422, RFC 9457) con el campo; en la base, `check_violation` |
| Bytes por campo, del JSON que se guarda (`JSON.stringify`, UTF-8) | 131072 (128 KiB) | `auditar()` (`LIMITES_DE_AUDITORIA.bytes`) | ídem |
| Bytes por campo, del texto de `jsonb` | 262144 (el doble) | `auditar()` lo estima (`bytesDeJsonb()`, `BYTES_DE_JSONB_EN_LA_BASE`) y `auditoria.encadenar()` lo mide; la base es la red para el INSERT directo | en `auditar()`, el mismo `ErrorDeDominio`; en la base, `check_violation` |

Son holgados: los registros reales de los módulos son objetos planos de pocos niveles y pocos KB. Con 128 KiB, la huella en la base (`auditoria.json_canonico()`) tarda menos de medio segundo aun si el campo es solo números; sin límite, un millón de números la retenía unos 40 s y unos 600 niveles desbordaban la pila. La base mide el texto de `jsonb`, que suma espacios y escribe los números sin exponente, por eso su tope es el doble.

Como el texto de `jsonb` puede pasar el doble aun con un JSON de JS chico (mil `1e300` ocupan 6 KB en JS y unos 300 KB en `jsonb`, porque `numeric` escribe `1` y 300 ceros), `auditar()` también estima ese texto antes de tomar la cabeza: separadores `", "` y `": "`, textos escapados como `JSON.stringify` en UTF-8 y cada número sin exponente, con los decimales de la entrada (`1e-7` → `0.0000001`). La estimación nunca es menor que `octet_length(valor::text)` de la base, así que lo que pasa `auditar()` no lo rechaza `encadenar()`. Además, `auditar()` rechaza con el mismo `ErrorDeDominio` un texto o una clave con U+0000 o con un surrogate sin pareja, que PostgreSQL no admite en `jsonb` (22P05 y 22P02): sin ese control llegarían al INSERT con la cabeza ya tomada y saldrían como un 500.

## Hora del registro

`registrado_en` la pone la base, en milisegundos: es la precisión de la huella (`toISOString()`) y de `verificarCadena()`. `encadenar()` rechaza con `check_violation` un `registrado_en` con resto menor al milisegundo, uno que retrocede respecto del anterior y uno posterior a la hora de la base.
