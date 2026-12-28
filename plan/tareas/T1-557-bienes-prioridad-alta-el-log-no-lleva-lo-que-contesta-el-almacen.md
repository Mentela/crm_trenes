---
id: T1-557
titulo: Bienes: prioridad alta: el log no lleva lo que contesta el almacén de archivos
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-540, T1-536]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Desde [T1-540](T1-540-worker-la-cola-de-las-tareas-programadas-no-guarda-el-mensaje-del-error.md) lo que falla en el worker llega al log sin el texto que contestó el almacén. Este módulo escribe avisos por su cuenta y pone ahí el mensaje de S3, que en un permiso negado nombra al usuario del almacén y al objeto. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Cubre los cuatro lugares: la conciliación de fotos y los cierres manuales de fotos y de PDF, que usan `detalleDelError` (`comprobacionDelAlmacen.ts`), y `conciliacionDePdfsDelActa.ts`, que arma el suyo aparte. Los cierres manuales corren en la API.
- De un error del almacén quedan el código, el estado HTTP y el id del pedido. No quedan su mensaje ni los campos que el cliente S3 copia de la respuesta (`AWSAccessKeyId`, `Key`, `StringToSign`).
- La clave del objeto sigue en el aviso, puesta por el módulo: alguien tiene que encontrar el archivo.
- Tests con un error de S3 que traiga usuario, clave de acceso y `StringToSign`: ninguno llega al log ni a la base, en cada lugar.
- No cambia qué se concilia, qué queda pendiente ni qué se audita. Si un assert existente exige el mensaje, la nota dice qué exigía y por qué cambia.
- Si conviene un filtro común en `plataforma/`, es otra tarea: esta no sale del módulo. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 9; REQ-PLA-003.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #569, 2026-12-28.

### Qué se hizo

- **Un solo filtro para el módulo**, `src/aplicacion/errorDelAlmacen.ts`. Es una lista de lo que queda, no de lo que se saca: `{ codigo, estado, pedido }`. El mensaje, la pila, las causas y las propiedades del error no se copian nunca.
- **Cada uno queda solo si tiene la forma de uno**, porque los pone quien contesta; si no, `null`:
  - el código, si es uno de red o de Node, el de un error de dominio, un nombre como `AccessDenied` (palabras con mayúscula, sin números salvo `S3` y `SHA256`) o el estado como texto;
  - también el código, si Node lo pone en el propio proceso antes de que haya una respuesta: el de un certificado que no se acepta (lista cerrada), el de OpenSSL (`ERR_SSL_*`) o el de un cuerpo comprimido que no se puede abrir;
  - el estado, si es un entero de 100 a 599;
  - el id del pedido, si son 16 letras o números, como en S3 y en MinIO, o un UUID. Una clave de acceso de AWS tiene 20.
- Si el error envuelve a otro (una causa, un `AggregateError`), queda lo del primero que dice algo de la respuesta o de la red. Un almacén caído se ve como `ECONNREFUSED`, no como `TypeError`.
- La clave del objeto la pone siempre el módulo. En los dos cierres manuales venía solo adentro del mensaje: ahora es un campo del aviso.
- `ErrorDelAlmacen` es lo que sale del módulo en lugar del error original, como causa de otro o hasta el log de la API.
- Se sigue el criterio de `apps/worker/src/fallas.ts` (T1-540). No se importa: es de una app. Este es más estricto, porque allá el id del pedido y el código admiten más formas.

### Por dónde pasa un error del almacén

| Camino | Antes | Ahora |
| --- | --- | --- |
| Conciliación de fotos: la guardada más reciente y la más cercana (`comprobacionDelAlmacen.ts`) | Aviso con el mensaje de S3; el nombre, sin validar, también en el error que recibe el worker | **Cambia** |
| Conciliación de fotos: la pendiente, al consultarla y al leerla | Aviso con el mensaje | **Cambia** |
| Conciliación de PDF: el asentado, y el pendiente al consultarlo, leerlo y mirar su historial (`conciliacionDePdfsDelActa.ts`) | Aviso con el mensaje, armado aparte | **Cambia** |
| Cierre manual de fotos (API): la pedida, las de control y, desde T1-536, la que está y no se puede asentar | Aviso con el mensaje; el original, como causa del 503 | **Cambia** |
| Cierre manual de PDF (API): el pedido y los de control | Lo mismo | **Cambia** |
| Verificación del inventario y de la constatación de un reclamo (API) | **No estaba en el criterio.** El error original salía como 500 y el log de la API lo escribía entero, con `AWSAccessKeyId` y `StringToSign` | **Cambia:** sigue el 500, con un `ErrorDelAlmacen` en el log |
| Carga de fotos, del PDF del acta, de sus comunicaciones y de las evidencias de un reclamo | El original iba como causa del 502. Hoy la API no escribe las causas de un error de dominio | **Cambia:** la causa es un `ErrorDelAlmacen`, para que no dependa de quién la escriba |
| Respuestas HTTP de todos esos casos | Texto fijo del módulo | No cambia: nunca llevaron el mensaje |
| Auditoría de una carga de evidencias que falla | El código y el estado del error de dominio, que están escritos en el código | No cambia |
| Base: `lecturas_vencidas`, la marca de cada foto o PDF y los pedidos de cierre | Un contador o un motivo de una lista cerrada; con un error no se escribe nada más | No cambia |
| Eventos | Ninguno sale de un error del almacén | No cambia |
| Lo que recibe pg-boss al fallar la corrida (`AlmacenSinComprobar` y los demás) | El motivo, el id y el código | Cambia solo el código, que ahora se valida |
| `mirarElLote` | Un error solo suma en `sinRespuesta` | No cambia: no lo escribe |
| La subida que sigue sola después del plazo (`subirPdf`) | Su error se descarta | No cambia |
| `registrarError` de las conciliaciones y «no se pudo auditar lo visto» | Son errores de la base: los del almacén se atrapan antes | No cambia |
| Errores de dominio de `@crm/archivos` (`conflicto`, `huella-no-coincide`…) | Texto propio con la clave que pidió el módulo, sin nada de la respuesta | No cambia, tampoco como causa |
| Los hallazgos (versión, tipo y huella de lo que está en la clave) | Van al log y a la auditoría. Los contesta el almacén, pero no son un error: son la prueba de lo que se encontró | No cambia: la tarea pide no tocar qué se audita |

**No cambia qué se concilia, qué queda pendiente ni qué se audita.** Qué es transitorio se sigue decidiendo con el error original.

### Los códigos de TLS se perdían

Lo encontró la revisión de la PR #578. Con el certificado del almacén vencido o autofirmado quedaba `{ codigo: "Error", estado: null, pedido: null }`; por `fetch`, `TypeError`. Como no hay respuesta, tampoco hay id de pedido: quien opera no podía saber qué pasaba. Ahora queda el código, solo, como causa y dentro de un `AggregateError`:

- **Certificados:** los 28 de «X509 certificate error codes» de la documentación de `tls`, comparados con `X509Pointer::ErrorCode` (`deps/ncrypto/ncrypto.cc`) en Node 24.24.0: son los mismos. Van en una lista cerrada, porque no tienen un prefijo que los separe de un dato. Se suma `UNSPECIFIED`, que no está documentado y es lo que pone Node con cualquier otro motivo: se ve con una clave RSA de 1024 bits.
- **OpenSSL:** los `ERR_SSL_*` que empiezan con el nombre de una versión (`SSL/TLS`, `SSL3`, `SSLV3`, `TLSV1`, `TLSV13`) o con `X509`. Fuera de esos nombres no se admite ninguna cifra. La barra es de OpenSSL 3.5, el de Node 24.24: un cifrado que no coincide da `ERR_SSL_SSL/TLS_ALERT_HANDSHAKE_FAILURE`, no `ERR_SSL_SSLV3_…`.
- **Otra familia que se perdía:** la de un cuerpo comprimido que `fetch` no puede abrir, en la lectura de un PDF por la URL firmada: `Z_DATA_ERROR` y los demás de zlib (lista cerrada), `ZSTD_error_*` y los `ERR__ERROR_*` de Brotli que terminan en 1 o 2.
- `ERR_TLS_CERT_ALTNAME_INVALID` ya entraba. Queda solo su código: el error original trae el certificado, su titular y el host.

Se probaron además, con los dos clientes, un host que no existe, una conexión cortada, una respuesta incompleta y un servidor HTTP en lugar de HTTPS: ya dejaban su código.

### Qué se pierde y qué queda sin cubrir

- Con el cliente S3, casi todas las fallas de OpenSSL llegan como `EPROTO`: Node pone el motivo solo en el mensaje y en otros campos, que no se copian. Dice que falló TLS, no por qué. Por `fetch` sí queda el `ERR_SSL_*`.
- Quedan afuera los `ERR_SSL_*` con otras cifras o signos (`…_LOAD_SSL3_MD5_ROUTINES`, `AT_LEAST_(D)TLS_1.2_…`, `CAN'T_FIND_SRP_…`): son de configurar OpenSSL o de quien atiende. Tampoco entran los `ERR_OSSL_*` con cifras, de leer una clave o un certificado propios, que este módulo no usa.

- Los textos de `@crm/archivos` sin código («el bucket no devolvió versión», «retención incompleta») quedan como `Error`. El de un bucket que no existe se ve por su causa: el código y el 404.
- Los textos que escribía el módulo pasaron a ser códigos: `LecturaVencida`, `ClaveCambiada` y `LecturaRechazada`, esta con el estado y el id del pedido.
- La forma no prueba el origen: un almacén que contestara como código una palabra con mayúscula («Juana») la vería en el log. Cerrarlo pide una lista de todos los códigos de S3, y uno nuevo dejaría de verse.
- Tampoco se distingue de un id de pedido una clave de acceso de 16 letras mayúsculas o números, como puede tener un MinIO: no usar una de ese largo.
- Un almacén que use otra forma de id de pedido deja `pedido: null`.
- `modulos/sucesos` tiene el mismo problema: es [T1-558](T1-558-sucesos-prioridad-alta-el-log-no-lleva-lo-que-contesta-el-almacen.md).

### Tests

- `src/http/avisosDelAlmacen.test.ts`, por ruta o por la tarea del worker, atendido con `crm_app` y con PostgreSQL y MinIO reales. Cada camino con cinco errores: solo, como causa, en un `AggregateError`, con un código, un estado y un pedido inventados, y el de una respuesta que no es HTTP. Llevan usuario, clave de acceso, `StringToSign`, una clave ajena y el id extendido; se buscan en todo lo escrito al log, en las respuestas, en los errores con todo lo que cuelga de ellos y en todas las tablas de la base. Además, dos casos con el S3 real y la clave secreta equivocada.
- **En rojo antes:** con el código anterior fallaron los 101 que tenía. No se corrieron en rojo el del PDF con el S3 real, que se escribió después del código, ni `src/aplicacion/errorDelAlmacen.test.ts` (la forma de cada dato), que se escribió antes.
- **Los códigos de TLS**, en `src/aplicacion/errorDelAlmacen.test.ts` cada código de tres maneras y los textos parecidos que no pasan (un nombre, claves de acceso de 16 y de 20, también detrás de un prefijo). En `src/aplicacion/errorDeTlsDelAlmacen.test.ts`, el cliente S3 y el `fetch` reales contra un servidor HTTPS local: certificado autofirmado, vencido, que todavía no vale, con clave débil y de otro host, versión de TLS y cifrado que no coinciden. El certificado se arma en el test y su clave queda en memoria: ninguna en el repo, ni una dependencia nueva. En rojo antes, 44 de los 100 de los dos archivos; los otros son los que ya estaban, los que no tienen que pasar y los dos códigos que ya entraban.
- **Controles quitados de a uno**, diecinueve, y cada uno hizo fallar al menos un test: validar cada dato, mirar las causas, cada aviso, cada error que sale y la clave en los dos cierres.
- **Asserts que cambian en tests existentes.** Todos exigían el mensaje o el error original:
  - `src/aplicacion/conciliacionDeFotos.test.ts`, «un error del almacén deja la foto pendiente…»: exigía «Las credenciales del S3 vencieron» en el aviso; exige el aviso exacto, con la clave y sin ese texto.
  - `src/aplicacion/conciliacionDeFotos.test.ts`, «un error al leer la retención…»: exigía «Access Denied»; exige el aviso exacto, con el código, el 403 y la clave, y que ese texto no esté.
  - `src/aplicacion/conciliacionConElAlmacenEquivocado.test.ts`, «un almacén que no responde la comprobación…»: exigía en el log «Access Denied a la cuenta interna»; exige el código y que «cuenta interna» no esté en ningún aviso.
  - `src/aplicacion/evidencias.test.ts`, «un error del almacén que no dice nada del archivo…»: exigía que saliera el mismo objeto de error; exige un `ErrorDelAlmacen` con la clave pedida y su mensaje fijo. Cambió también el título, que decía «se relanza».
  - `src/http/historialDeLosPdfDelActa.test.ts`, siete tests de la verificación que no termina: exigían el mismo objeto de error de la lectura que falló; exigen un `ErrorDelAlmacen` con la clave de ese PDF y su mensaje fijo, así que se sigue viendo cuál falló.
- `src/entorno.test-utils.ts` suma una opción para ver el error que llega al manejador de la app. Sin ella no cambia nada.
- **Verificación (Node 24, 2 procesos, base y MinIO locales):** `modulos/bienes`, `apps/worker` y `apps/api`, 124 archivos y 1698 tests en verde; lint, tipos de `bienes`, límites y trazabilidad en verde. `pnpm verificar` completo queda para el CI. Con los códigos de TLS se repitió `modulos/bienes`, 70 archivos y 1044 tests en verde, con lint, tipos de `bienes`, límites y trazabilidad.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** cuando el almacén de archivos rechaza un pedido, contesta con datos que no tienen que quedar en el registro de actividad del sistema: el usuario del almacén, la clave de acceso y lo que se firmó. El módulo de bienes copiaba esa respuesta al conciliar y al cerrar a mano fotos y PDF del acta, y al verificar un inventario o un reclamo. Ahora anota solo el código del error, el estado de la respuesta y el número del pedido, y solo si tienen la forma esperada. Sigue anotando qué archivo era.
  Cambiaron comprobaciones de tests que ya existían, porque exigían ese texto o el error original. En `modulos/bienes/src/aplicacion/conciliacionDeFotos.test.ts` (dos) y `modulos/bienes/src/aplicacion/conciliacionConElAlmacenEquivocado.test.ts` (una) se exigía el mensaje del almacén en el aviso y ahora se exige el código y que el mensaje no esté. En `modulos/bienes/src/aplicacion/evidencias.test.ts` (una) y `modulos/bienes/src/http/historialDeLosPdfDelActa.test.ts` (siete tests) se exigía que saliera el error original y ahora se exige uno propio que nombra el archivo que falló.
- **Por qué es sensible:** el registro de actividad lo lee quien opera el sistema y puede guardarse en otro lado. El usuario del almacén puede ser una persona (Ley 25.326), y la clave de acceso ayuda a entrar al lugar donde están las evidencias.
- **Qué mirar:** ¿alcanzan el código, el estado y el número del pedido para que quien opera encuentre la causa de una falla? El texto completo ya no queda en ningún lado: para verlo hay que buscar el pedido en el registro del propio almacén. ¿Está prendido ese registro donde se va a instalar?
- **Si está mal:** si falta algún camino, un dato del almacén vuelve a quedar en el registro y hay que cambiar la clave de acceso. Si se sacó de más, una falla tarda más en entenderse. En ningún caso se pierde un archivo ni cambia qué fotos o PDF quedan pendientes.
