---
id: T1-666
titulo: Informes: la clave de un PDF emitido se anota antes de subirlo
etapa: 1
modulo: plataforma/informes
estado: hecha
depende: [T1-640]
requisitos: []
requiere_humano: true
---

## Objetivo

`emitir` sube el PDF y después registra la emisión. Cuando quien llama audita en `alRegistrar`, como los documentos a la CNRT de sucesos, y la auditoría está ocupada, falla y el PDF queda en el almacén, que no se puede vaciar, sin nada que lo nombre. Repetir la emisión sube otro.

## Criterio de aceptación

- **La clave se anota y se confirma antes de subir,** como `registrarActa` de la red (`modulos/red-ferroviaria/src/aplicacion/actaDeTdP.ts`) o `cargas_de_evidencia` de sucesos. Con la auditoría ocupada no queda en el almacén ningún archivo que nada nombre (test con la cabeza tomada de verdad por otra conexión, contando los objetos del almacén).
- Repetir una emisión que falló no deja dos PDF sin explicación: usa el ya subido o queda anotado cuál se descartó (test).
- Una emisión que hoy sale bien da el mismo PDF, el mismo número y la misma huella (test).
- La interfaz que usa sucesos no cambia. Si tuviera que cambiar, se frena y se dice.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; `plataforma/informes/src/informes.ts`

## Notas

- **Sensible, prioridad media, antes de cargar datos reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 9 (Evidencias que no se pueden borrar).
- Sin `alRegistrar` que audite, no pasa.
- Comprobado el 2026-12-31 con la base, el almacén y la auditoría tomada de verdad, sobre la rama de la PR #641.
- Pedida por la sesión de revisión al leer la PR #641, 2026-12-31. No la frena.

### Qué se hizo (2026-12-31)

- **Se anota antes de subir.** `emitir` confirma una fila en `informes.subidas_de_pdf` (migración 0004, tabla nueva, sin tocar datos) y recién después sube el PDF. No se audita: tiene que quedar aunque la auditoría esté ocupada. Es la forma de `cargas_de_evidencia` de sucesos y de T1-665 en ambiente; la de la red, que anota en la auditoría, contestaría 503 y ataría este paquete a `@crm/auditoria`, que hoy usa solo en los tests.
- **Un reintento no usa el PDF ya subido: sube otro, y queda anotado cuál se descartó.** Es la segunda de las dos salidas que admite la tarea. Un assert existente (`informes.test.ts`, «si alRegistrar falla…») exige que el reintento use otra clave. El costo es un archivo más en el almacén por cada intento que falla, igual que antes.
- **Lo anotado y no usado se encuentra** con la consulta que está al principio de `db/migraciones/0004-subidas-de-pdf.sql`: una subida sin informe con su mismo id. En `informe_que_vale` dice qué informe se emitió en su lugar; vacío, que ese documento no se emitió con ese corte y esa versión de la plantilla. Emitido con otro corte es otro documento: la consulta no lo relaciona, y está en `informes.emitidos`. Una recién anotada puede ser una emisión en curso. Si la subida no llegó, en el almacén no hay nada con esa clave. No hay un aviso automático.
- **El que vale se busca por lo que identifica al documento, no por la huella** (corregido tras la revisión de la PR). Los documentos a la CNRT llevan la hora de emisión, así que cada intento da otro PDF y otra huella: la primera versión de la consulta los dejaba siempre en vacío. Ahora la fila anota también `documento`, el primer renglón del encabezado del PDF («Corresponde a día: …», «Semestre 1 de la concesión: …»), y se compara eso junto con la empresa, la línea, la plantilla, la versión y el corte. Sale de lo que la plantilla ya compone: no cambia lo que sucesos pasa ni recibe.
- **Es una convención, no un control:** que el primer renglón diga de qué es el documento y no cambie entre intentos está escrito en `src/documento.ts`, y las cuatro plantillas de hoy lo cumplen. Si una futura no lo cumple, la emisión sale igual, pero la consulta no relaciona sus intentos.
- **El estado de situación del tablero** se emite con el corte del momento: dos pedidos en momentos distintos son dos documentos, y la consulta no relaciona uno con otro.
- También quedan anotados el PDF de la emisión que pierde contra otra igual a la vez, y el que quedaría si el proceso muere después de subir.
- **Numeración:** un informe no lleva número correlativo, ni acá ni en los documentos a la CNRT. Lo identifica un id al azar (`inf_…`), que la fila anotada comparte. La tabla no usa ninguna secuencia, así que no se consume nada ni queda un hueco.
- **El PDF no cambia:** la misma plantilla y los mismos datos dan la misma huella fija de antes.
- **La interfaz que usa sucesos no cambia:** ni los parámetros, ni el resultado, ni cuándo se llama a `alRegistrar`.

**Lo que no resuelve:**

- Los PDF que quedaron sin nombre antes de este cambio siguen igual.
- La fila no dice quién pidió la emisión: `emitir` no lo recibe, y agregarlo cambiaría la interfaz. Dice la empresa, la línea, la plantilla, el corte, de qué día o semestre es y la hora.

**Permisos y exportación completa:** `crm_app` lee y agrega; no cambia ni borra. `crm_worker` no recibe nada, porque el worker no emite. `crm_exportacion` lee la tabla como a las demás, sin cambiar nada. En la exportación completa sale entera, con y sin los reservados. `documento` es solo el día, el semestre o el corte. Ni `documento` ni `clave` llevan nombres. La tabla no lleva los datos del informe, ni la huella ni el tamaño del PDF. No hace falta tocar `apps/worker`.

**La fila no lleva la huella ni el tamaño del PDF** (se quitaron tras la revisión de la PR; Ley 25.326, art. 4). El PDF es determinista: con la huella de uno descartado, que salía en la exportación sin los reservados, se podía probar un nombre reservado después, y el tamaño ayudaba a lo mismo. Ninguna de las dos hace falta para encontrar el archivo ni para saber cuál vale. Quien necesite la huella de un PDF descartado la calcula leyendo el archivo del almacén por su clave. La migración 0004 no estaba integrada: se corrigió ahí mismo. `informes.emitidos` no cambia y sigue con la huella y el tamaño de cada informe emitido.

### Verificación

- Los tests nuevos (`src/subidas.test.ts`) se vieron en rojo antes, con la tabla creada y `emitir` sin cambiar: los nueve fallaban porque no había nada anotado. Usan la conexión de `crm_app`, PostgreSQL y MinIO reales, un bucket propio que se lista entero y la cabeza de la auditoría tomada por otra conexión. La consulta que corren es la de la migración, leída del archivo. En dos casos el almacén va envuelto, para hacer coincidir dos subidas y para cortar una.
- **Un assert existente cambió, sin aflojarse:** en `permisos.test.ts`, la lista cerrada de permisos del esquema. Exigía que `crm_app` tuviera solo USAGE en el esquema y SELECT e INSERT en `emitidos`; ahora exige eso más SELECT e INSERT en `subidas_de_pdf`, y nada más. El título lo dice.
- `plataforma/informes` no tiene rutas. Se probó además por `POST /sucesos/documentos-a-la-cnrt` con un test que no queda en el repositorio, porque es de otro módulo: con la auditoría tomada y un segundo pedido después, quedan dos subidas anotadas. Tras la revisión se repitió con el reloj 63 segundos más adelante en el segundo pedido: dos partes de días distintos con el mismo corte y el registro semestral. Con la consulta anterior los tres daban vacío; con la nueva, cada descartado nombra a su informe y no al del otro día.
- Tras la revisión se agregaron dos tests, vistos en rojo antes: el reintento con otra hora de emisión, y que el parte de otro día, de otra línea o de otro corte no figure como el que vale.
- **Sin la huella ni el tamaño (tras la revisión):** un test nuevo compara la lista cerrada de columnas de la tabla, leída de la base, y falla si vuelve la huella, el tamaño o los datos del PDF. Se vio en rojo antes de quitar las columnas. Cuatro tests de esta misma PR que leían la huella o el tamaño de la fila ahora leen el archivo del almacén por la clave anotada: que con la auditoría ocupada el que quedó es ese PDF (exigía una huella con forma válida, ahora la huella fija de esa versión); que los tres intentos dieron el PDF del informe; que con otra hora de emisión son dos PDF distintos; y que la emisión que sale bien deja en esa clave la huella y el tamaño del informe. Ningún assert que ya estuviera en `desarrollo` cambió por esto.
- Con ese cambio, con Node 24 y dos procesos: `plataforma/informes` entero (75) y, juntos (770), `apps/worker/src/exportacion` entero y los 26 archivos de tests de sucesos que emiten documentos o nombran los informes. También lint, límites, trazabilidad y los tipos de informes y sucesos.
- Antes de ese cambio, con Node 24 y dos procesos: `plataforma/informes` entero (74), `modulos/sucesos` entero (2533), que es el único módulo que usa `emitir`, `apps/worker` entero (556, con la exportación completa) y `apps/api` entero (488). Con lo corregido tras la revisión se corrieron otra vez los cuatro. También lint, límites, trazabilidad y los tipos de informes, sucesos, API, worker y datos de prueba.
- `apps/datos-de-prueba`, que emite partes por la API: pasan todos menos ocho de `cargar.test.ts`, que exigen que el bucket de prueba no exista. En esta máquina ya existía, porque el almacén es compartido y no se vacía. En el CI cada corrida levanta el suyo. La corrida completa de `pnpm verificar` queda para el CI.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** media
- **Qué cambió:** Cuando se emite un documento en PDF, como el parte diario para la CNRT, el sistema anota qué archivo va a guardar antes de guardarlo. Si algo falla en el medio, se sabe qué archivo quedó, de qué empresa y de qué día o semestre. Si después se vuelve a emitir con la misma fecha de corte, se sabe también cuál es el que vale.
- **Por qué es sensible:** El almacén de archivos no permite borrar nada durante toda la concesión. Antes, si la emisión fallaba a último momento, quedaba guardado un PDF que parecía un documento oficial y que nadie podía explicar, y cada reintento dejaba otro.
- **Qué mirar:** Repetir una emisión que falló sigue guardando otra copia del PDF: ahora consta cuál se descartó, pero ocupa lugar y no se puede borrar. Si se repite con otra fecha de corte, el sistema lo toma como otro documento y no relaciona los dos. ¿Alcanza con eso, o conviene que use la copia que ya estaba? Además, lo que quedó sin usar hay que buscarlo con una consulta, porque el sistema no avisa, y la anotación no dice quién pidió el documento. No guarda la huella ni el tamaño del PDF, porque con ellos se podría probar un nombre reservado: para compararlo con otro hay que leer el archivo. Los archivos que quedaron sueltos antes de este cambio siguen sin anotar.
- **Si está mal:** Podría no poderse emitir un documento para la CNRT, y habría que repetirlo. Los documentos ya emitidos no cambian: solo se agregó una tabla.
