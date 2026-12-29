---
id: T1-381
titulo: Bienes: la lectura del inventario y del reclamo no muestra la clave ni la versión del PDF en el almacén
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-356]
requisitos: [REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Leer el inventario inicial o un reclamo devuelve `clave` y `version` de cada PDF (`archivo` y `constanciaDeEnvio`) a cualquiera que los lea, también a la CNRT. Son identificadores internos del almacén. T1-356 los sacó de la verificación; acá se sacan de las lecturas. Decidido por la sesión de revisión, 2026-12-22 (PR #406).

## Criterio de aceptación

- Los roles externos (CNRT y AC) no ven clave, versión ni bucket: reciben el documento y un enlace de descarga firmado, de corta duración.
- El concesionario los ve solo si la interfaz los usa; si no, tampoco.
- El enlace respeta el alcance y el rol de quien lo pide, y la descarga queda auditada como las que ya hay.
- Un test por rol, que busque la clave, la versión y el bucket en toda la respuesta. OpenAPI y `SPEC.md` al día.
- `pnpm verificar` en verde, y e2e si cambia una pantalla.

## Fuentes

- Contrato 5.4.2 y 9.6.7; Ley 25.326, art. 9 (seguridad de los datos); [plan/decisiones.md](../decisiones.md), 2026-12-22.

## Notas

- **Sensible:** cambia lo que lee la CNRT.
- **Cambio al criterio:** donde dice «un enlace de descarga firmado, de corta duración», vale «el PDF, por la API y con su sesión». Lo decidió la sesión de revisión en la PR #604, 2026-12-29, por delegación y sin ADR. Por qué:
  - La URL firmada muestra el servidor, el bucket, la clave, la versión y el identificador de la clave de acceso del almacén (`X-Amz-Credential`): lo mismo que la tarea pide no mostrar.
  - No es un patrón nuevo: `archivoDelEnvioALaCnrt`, de sucesos, y su ruta ya entregan así su archivo.
  - Se audita la entrega, no el pedido de un enlace, y la CNRT no necesita llegar al almacén.
  - Fuentes: contrato 5.4.2 y 9.6.7; Ley 25.326, arts. 4 y 9.
- **La descripción de la PR #604 quedó vieja** y no se puede editar: habla de enlaces de 5 minutos. Vale esta nota.
- **Qué se hizo:**
  - Ninguna respuesta del inventario inicial ni de los reclamos dice la clave, la versión ni el bucket de un PDF, a ningún rol: lleva la huella y el tamaño. Vale para leer uno, para los listados y para lo que responden las rutas que cargan, confirman o editan. El concesionario tampoco los ve, porque ninguna pantalla los usa.
  - Cuatro rutas nuevas entregan el PDF: `GET /bienes/inventarios-iniciales/:id/acta/pdf`, `…/comunicaciones/:comunicacionId/pdf`, `GET /bienes/reclamos/:id/constatacion/pdf` y `…/constatacion/comunicaciones/:comunicacionId/pdf`. Antes no había ninguna forma de bajarlos.
  - **Orden:** alcance, rol, lectura de la versión registrada, comparación de su huella con la de la fila, auditoría y entrega. `leer` de `@crm/archivos` compara contra el metadato del almacén; la comparación con la fila es de bienes. Si la huella no coincide o la auditoría falla, no sale ni un byte.
  - **Auditoría:** `descargar-pdf`, con quién, qué documento, su huella y «entregado por la API». Que el usuario lo recibió no se puede saber.
  - **Respuesta:** `application/pdf`, para guardar con un nombre fijo sin datos de personas, `no-store` y `nosniff`. No hay `HEAD`: Fastify lo atiende con el mismo camino y dejaría auditada una entrega que no hubo.
  - **Errores:** 502 `pdf-no-coincide`, 502 `pdf-no-encontrado` (falta el archivo, su versión o el bucket: no prueba que alguien lo cambió), 502 `pdf-no-disponible` y 503 `almacen-no-configurado`. No llevan la clave, la versión ni el bucket, tampoco en el log, que dice qué documento fue.
- **Quién baja qué:**
  - El acta del inventario y el acta de constatación: el concesionario de la empresa del registro y la CNRT. La CNRT ve el documento de los firmantes: es la prueba firmada, no se puede tapar sin cambiar su huella, la necesita para controlar el 9.6.7, y la cesión a un organismo en ejercicio de sus funciones no pide consentimiento (Ley 25.326, art. 11 inc. 3 b, con el 5 inc. 2 b).
  - Las constancias de envío: solo el concesionario de la empresa. Pueden nombrar a personas de cualquiera de los destinatarios y la CNRT no las necesita; es el criterio de sucesos. La CNRT sigue viendo en la lectura que la comunicación existe, con su fecha y su huella.
  - El operador y el subcontratista no bajan ninguno, tampoco combinando roles. Leen el registro.
- **Qué queda sin cubrir:**
  - No hay tope de descargas por usuario. Ahora pesa más que con un enlace: cada pedido lee el archivo entero en memoria, hasta `ARCHIVOS_TAMANO_MAXIMO_MB` (50 MiB por omisión), y suma un registro a la auditoría. Va en T1-601, de prioridad media, que se carga en la PR #608: antes de darle acceso a la CNRT con datos reales y a más tardar de la primera toma de posesión.
  - La red y la exportación siguen con sus URL firmadas: no las recibe nadie externo.
  - No hay pantalla que use estas rutas: no se tocó ninguna y no corresponden los e2e.
- **Asserts que cambian en tests existentes:** ninguno más débil.
  - `src/http/plugin.test.ts`: exigía la lista exacta de rutas; exige la misma más las cuatro nuevas.
  - `src/http/actaDelInventario.test.ts` y `src/http/constatacionDelReclamo.test.ts`: tomaban la clave y la versión de la respuesta y exigían que coincidieran con lo subido, el almacén y la auditoría. Ahora las toman de la fila (`pdfGuardado`), exigen lo mismo, y además que el PDF de la respuesta tenga solo la huella y el tamaño, iguales a los de la fila.
  - `src/http/historialDeLosPdfDelActa.test.ts` y `src/http/verificacionDelInventario.test.ts`: solo cambia de dónde sale la clave (la fila y no la respuesta). Sus asserts quedan igual.
- **Asserts que cambian en el test de esta misma PR** (`src/http/enlacesDeLosPdf.test.ts`, que conserva su nombre porque renombrarlo cuenta como borrarlo):
  - Exigía una URL que venciera a los 300 segundos, que abriera el PDF y que sin la firma diera 403. Exige el PDF en la respuesta, byte por byte, con sus encabezados.
  - Exigía que la CNRT bajara los cuatro documentos. Exige que baje las dos actas y reciba 403 con las dos constancias.
  - Exigía la auditoría `pedir-enlace-al-pdf` con la clave, la versión y el vencimiento. Exige `descargar-pdf` con la huella y sin esos datos.
  - Exigía 502 `enlace-no-disponible` con una clave de otro almacén. Exige 502 `pdf-no-coincide`, y 502 `pdf-no-encontrado` con una clave, una versión o un bucket que no existen.
- **Tests en rojo antes:** los 13 que cambian o se agregan con la entrega por la API. Después se rompieron a propósito, de a una, tres reglas: sin comparar la huella con la fila fallan 2 tests; sin esperar la auditoría, 4; auditando antes de leer y comparar, 4.
- **Verificación, con Node 24 y dos procesos:** lint, tipos, límites y trazabilidad en verde; `modulos/bienes`, `apps/api` y `apps/worker` completos en verde (130 archivos, 1860 tests). La corrida completa y la cobertura quedan para el CI.
- **Revisión:** la entrega por la API la leyeron dos revisiones independientes, sin nada crítico ni alto. Una marcó que un bucket mal configurado se informaba como si el PDF fuera otro: se corrigió, con su test en rojo antes. Antes, una independiente, con la PR abierta, encontró que cualquier rol que leía el inventario bajaba el PDF del acta con el documento de los firmantes. Se corrigió, y lo prueba un test por rol excluido, sobre los cuatro PDF y con el documento cargado y escrito en el acta. La sesión de revisión pidió después la entrega por la API y que las constancias sean solo del concesionario.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** al leer el inventario inicial o un reclamo ya no se ve en qué lugar del almacén está guardado cada PDF; queda su huella y su tamaño. El PDF lo entrega el sistema, con la sesión de cada usuario; el criterio pedía un enlace firmado y la sesión de revisión lo cambió el 2026-12-29. El acta firmada y el acta de constatación las bajan el concesionario de la empresa y la CNRT; las constancias de envío, solo el concesionario; el operador y el subcontratista, nada. Antes de entregar se comprueba que el archivo sea el registrado y se anota en la auditoría quién lo bajó. Antes esos PDF no se podían bajar. En tests que ya estaban, `plugin.test.ts` exigía la lista exacta de rutas y ahora exige la misma más las cuatro nuevas; `actaDelInventario.test.ts`, `constatacionDelReclamo.test.ts`, `historialDeLosPdfDelActa.test.ts` y `verificacionDelInventario.test.ts` tomaban la clave y la versión de la respuesta y ahora las toman de la base.
- **Por qué es sensible:** cambia lo que lee la CNRT (contrato 5.4.2 y 9.6.7). Los PDF nombran a quienes firmaron y a quien constató, y el del acta puede mostrar el documento de identidad de los firmantes, que T1-499 reservó (Ley 25.326, arts. 4 y 9). La CNRT lo ve: es la prueba firmada y no se puede tapar sin cambiar su huella (Ley 25.326, art. 11 inc. 3 b, con el 5 inc. 2 b).
- **Qué mirar:** que esté bien que la CNRT baje las dos actas con el documento de los firmantes a la vista y no las constancias de envío, y que el operador y el subcontratista no bajen ninguno, tampoco el acta de constatación de un reclamo de su ramal. Y que el tope de descargas por usuario, que falta, esté antes de darle acceso a la CNRT con datos reales: cada descarga lee el archivo entero en memoria.
- **Si está mal:** no se pierde ni se cambia ningún documento, y la auditoría dice quién bajó cada uno, pero lo bajado no se recupera. Sumar o sacar un rol es un cambio chico, en dos funciones.
