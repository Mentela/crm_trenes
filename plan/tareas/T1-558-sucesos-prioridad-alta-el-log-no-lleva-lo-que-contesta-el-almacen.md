---
id: T1-558
titulo: Sucesos: prioridad alta: el log no lleva lo que contesta el almacén de archivos
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-540]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Desde [T1-540](T1-540-worker-la-cola-de-las-tareas-programadas-no-guarda-el-mensaje-del-error.md) lo que falla en el worker llega al log sin el texto que contestó el almacén. Este módulo escribe avisos por su cuenta y pone ahí el mensaje de S3, que en un permiso negado nombra al usuario del almacén y al objeto. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Cubre los dos lugares de `conciliacionDeCargasDeEvidencia.ts`: el aviso de que no se pudo consultar el almacén y `errorParaElLog`.
- De un error del almacén quedan el código, el estado HTTP y el id del pedido. No quedan su mensaje ni los campos que el cliente S3 copia de la respuesta (`AWSAccessKeyId`, `Key`, `StringToSign`).
- La clave del objeto sigue en el aviso, puesta por el módulo: alguien tiene que encontrar el archivo.
- `errorParaElLog` saca el `detail` de PostgreSQL pero deja el mensaje, que también puede citar un valor: queda solo la clase y el código. Test con un error de la base que cite un nombre.
- Tests con un error de S3 que traiga usuario, clave de acceso y `StringToSign`: ninguno llega al log ni a la base, en cada lugar.
- No cambia qué se concilia, qué queda pendiente ni qué se audita. Si un assert existente exige el mensaje, la nota dice qué exigía y por qué cambia.
- Si conviene un filtro común en `plataforma/`, es otra tarea: esta no sale del módulo. `pnpm verificar` en verde.
- Mismo criterio y misma lista de códigos que [T1-557](T1-557-bienes-prioridad-alta-el-log-no-lleva-lo-que-contesta-el-almacen.md) (PR #578), también los de certificado. Si quedan dos listas iguales, la nota propone una tarea aparte para llevarla a `plataforma/archivos`: no se hace acá.
- Una subida que falla también deja su aviso, con la clave, el código, el estado y el número del pedido: que la causa no quede solo dentro del error que se le responde a quien subió ([T1-575](T1-575-bienes-una-subida-que-falla-deja-la-causa-en-el-log.md) es lo mismo en bienes).

## Fuentes

- Ley 25.326, arts. 4 y 9; REQ-PLA-003.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #569, 2026-12-28.

### Qué se hizo

- **Un solo filtro para el módulo**, `src/aplicacion/errorDelAlmacen.ts`, con las formas y las listas de [T1-557](T1-557-bienes-prioridad-alta-el-log-no-lleva-lo-que-contesta-el-almacen.md), también las de certificado, OpenSSL y compresión. De un error del almacén quedan `{ codigo, estado, pedido }`, cada uno solo si tiene la forma de uno; el mensaje, la pila, las causas y los demás campos no se copian. Con una causa o un `AggregateError` queda lo del primero que dice algo de la respuesta o de la red. De algo que no es un `Error`, los tres en `null`.
- **De un error de la base**, `{ nombre, codigo }`: la clase y el SQLSTATE, con `codigoDelError` de `@crm/nucleo`. La clase es la escrita en el código, no el `name` del error, que admite cualquier texto.
- **Las rutas reciben el almacén envuelto** (`sinLoQueContesta`): lo que falla sale como `ErrorDelAlmacen`, con la clave que pidió el módulo. Así el log de la API, que escribe el error de un 500 por su cuenta, no recibe el original. Está en `almacenDeEvidencias`, que usan todas, y en `informesDe` de `tablero.ts`.
- **Toda subida que falla deja un aviso** (`warn`) con la clave, el código, el estado, el número del pedido y el `traceId`: las evidencias, las de una medida, la constancia de un envío a la CNRT, su PDF y el del estado de situación. Lo escribe un solo gancho `onError` del plugin, también si el error es de dominio. La respuesta no cambia: el mismo 500, con el mismo cuerpo.
- **Sin migración**, y no cambia qué se concilia, qué queda pendiente ni qué se audita.

### Por dónde pasa un error del almacén o de la base

| Lugar | Antes | Ahora |
| --- | --- | --- |
| Conciliación de cargas: no se pudo consultar el almacén | Aviso con el nombre y el mensaje de S3; si no era un `Error`, entero como texto | **Cambia:** código, estado y pedido, con la carga y su clave |
| Conciliación de cargas: falla una carga (`errorParaElLog`) | Aviso con el nombre, el mensaje y cualquier `code` | **Cambia:** la clase y el código, con la carga |
| Conciliación de cargas: no se pudo mover el cursor | Lo mismo | **Cambia:** la clase y el código |
| Tablero: no se pudo calcular la recurrencia (`tablero.ts`) | **No estaba en el criterio.** El error de la base entero en el log de la API: mensaje, `detail` y pila | **Cambia:** la clase y el código, en `error` en lugar de `err` |
| Subida de una evidencia, de la de una medida, de la constancia de un envío a la CNRT, de su PDF y del PDF del estado de situación | **La API escribía el error de S3 entero**, con `AWSAccessKeyId` y `StringToSign`. La clave no la ponía el módulo | **Cambia:** el aviso del módulo, y en la línea del 500 un `ErrorDelAlmacen` |
| Lectura: verificación y exportación del expediente, PDF y verificación de un documento a la CNRT, constancia de un envío, PDF del estado de situación | Lo mismo | **Cambia:** en la línea del 500, un `ErrorDelAlmacen` con la clave |
| Respuestas HTTP | Un 500 con texto fijo, o el del error de dominio | No cambia |
| Errores de dominio de `@crm/archivos` (`conflicto`, `huella-no-coincide`, 404…) | Texto propio, con la clave que pidió el módulo | No cambia |
| Base: `conciliaciones_de_cargas_de_evidencia`, el cursor, las cargas y los eventos | Un estado y un motivo de una lista cerrada; de un error no se escribe nada | No cambia |
| Auditoría: marcas, verificación y exportación rechazada | Estados, ids y huellas. La versión y la huella encontradas las contesta el almacén, pero son la prueba de lo que hay, no un error | No cambia |
| Soltar el candado de una verificación que falló | Su error se descarta | No cambia |
| Un error de la base que sale de una ruta como 500 | Lo escribe `apps/api` entero, para todos los módulos | **No cambia:** ver «Qué queda sin cubrir» |
| Una tarea programada que falla entera (leer el cursor o las candidatas, las alertas) | El worker lo filtra desde T1-540: a la cola van la clase y el código, y un error de la base queda entero en el log | No cambia |

### La clave del objeto

Se revisó cómo se arma cada una y **ninguna lleva un nombre de archivo ni un dato de una persona**: `sucesos/<id del suceso>/evidencias/<id>.<ext>`, `sucesos/envios-a-la-cnrt/<id>.<ext>` e `informes/<plantilla>/v<versión>/<id>.pdf`. Los ids los genera el sistema y la extensión sale del tipo del archivo. El nombre que escribe la persona va a su columna y no a la clave.

### Qué se pierde y qué queda sin cubrir

- **Un error de la base que sale de una ruta como 500 sigue entero en el log de la API** («error no controlado»), con el `detail`, que puede citar un nombre. Lo escribe `apps/api/src/app.ts` para todos los módulos, y esta tarea no sale de sucesos. **Se propone una tarea para `apps/api`, antes de cargar datos reales.**
- Las dos listas quedan iguales en `modulos/bienes` y `modulos/sucesos`. **Se propone una tarea para llevar el filtro a `plataforma/archivos`**, con sus tests. [T1-575](T1-575-bienes-una-subida-que-falla-deja-la-causa-en-el-log.md) cambia algo del de bienes (`HTTPParserError`): conviene hacerla antes o pasar ese cambio acá.
- Un error de programación en la conciliación o en la recurrencia deja solo su clase (`TypeError`), sin la pila: lo pide el criterio. Lo mismo un error sin código, como una conexión a la base que se corta (`Error`).
- Valen los límites de T1-557: la forma no prueba el origen (una palabra con mayúscula pasa por código, una clave de acceso de 16 letras pasa por pedido), y con el cliente S3 casi toda falla de TLS llega como `EPROTO`.

### Tests

- `src/http/avisosDelAlmacen.test.ts` (67), por ruta y por la tarea del worker, atendido con `crm_app`, con PostgreSQL y MinIO reales. Las cinco subidas, las seis lecturas y la conciliación, cada una con cinco errores: solo, como causa, en un `AggregateError`, con un código, un estado y un pedido inventados, y uno que no es un `Error`. Llevan usuario, `AWSAccessKeyId`, `Key` y `StringToSign`. Además, el S3 real con la clave secreta equivocada, y tres errores reales de PostgreSQL que citan un nombre. Se buscan en todo lo escrito al log, en las respuestas y, al final, en todas las tablas. Tarda unos 2 s.
- `src/aplicacion/errorDelAlmacen.test.ts` (96): la forma de cada dato, con los casos de bienes, y lo que queda de un error de la base. No se repitió el del servidor HTTPS local de T1-557, porque prueba al cliente S3 y a Node, no a este módulo.
- **En rojo antes:** con el código anterior fallaron 65 de los 67; los otros dos son controles (que atiende `crm_app` y que la base queda limpia). El de la recurrencia fallaba también por un dato mal puesto: corregido, se comprobó que falla si `tablero.ts` vuelve a como estaba. `errorDelAlmacen.test.ts` se escribió después del código.
- **Controles quitados de a uno**, dieciséis, y cada uno hizo fallar al menos un test.
- **Asserts que cambian en tests existentes**, dos, porque exigían el mensaje:
  - `src/aplicacion/conciliacionDeCargasDeEvidencia.test.ts`, «un error del almacén deja la carga pendiente…»: exigía «credenciales», que es del mensaje del almacén; exige el aviso exacto, con la carga, la clave y el código, y que esa palabra no esté. Los demás asserts del test siguen igual.
  - `src/http/indicadores.test.ts`, «si la red ferroviaria falla, el tablero sigue…»: exigía en el log un `err` con el mensaje «la red no responde»; exige exactamente `{ error: { nombre: "Error" } }`.
- `src/entorno.test-utils.ts` suma una opción para recibir el log de la app y da el S3 de prueba. Sin la opción no cambia nada.
- **Verificación (Node 24, 2 procesos, base y MinIO locales):** `modulos/sucesos`, 134 archivos y 2421 tests, y `apps/api` con `apps/worker`, 57 y 757, en verde; lint, tipos de los tres, límites y trazabilidad en verde. `pnpm verificar` completo queda para el CI.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** cuando el almacén de archivos rechaza un pedido, contesta con datos que no tienen que quedar en el registro de actividad del sistema: el usuario del almacén, la clave de acceso y lo que se firmó. El módulo de sucesos dejaba pasar esa respuesta al conciliar las evidencias, al subirlas y al leerlas, y también con los documentos y las constancias que van a la CNRT. Ahora anota solo el código del error, el estado de la respuesta y el número del pedido, y qué archivo era. De un error de la base de datos, en la conciliación y en el tablero, anota solo el tipo y el código. Toda subida que falla deja además su propio aviso. Quien sube un archivo recibe la misma respuesta que antes.
  Cambiaron dos comprobaciones de tests que ya existían, porque exigían ese texto. En `modulos/sucesos/src/aplicacion/conciliacionDeCargasDeEvidencia.test.ts` se exigía una palabra del mensaje del almacén y ahora se exige el aviso exacto y que esa palabra no esté. En `modulos/sucesos/src/http/indicadores.test.ts` se exigía el mensaje del error y ahora se exige solo su tipo.
- **Por qué es sensible:** el registro de actividad lo lee quien opera el sistema y puede guardarse en otro lado. El usuario del almacén puede ser una persona, y un error de la base puede citar el nombre de alguien (Ley 25.326). La clave de acceso ayuda a entrar al lugar donde están las evidencias de los accidentes.
- **Qué mirar:** queda un caso afuera, que no es de este módulo: si la base falla mientras se atiende un pedido, la API anota el error entero, y puede citar un nombre. ¿Se resuelve en una tarea aparte antes de cargar datos reales? ¿Alcanzan el código, el estado y el número del pedido para que quien opera encuentre la causa? El texto completo solo queda en el registro del propio almacén, si está prendido.
- **Si está mal:** si falta algún camino, un dato del almacén o de una persona vuelve a quedar en el registro y puede haber que cambiar la clave de acceso. Si se sacó de más, una falla tarda más en entenderse. En ningún caso se pierde un archivo ni cambia qué evidencias quedan pendientes.
