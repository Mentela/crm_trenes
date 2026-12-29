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
- **Qué se hizo:**
  - Ninguna respuesta del inventario inicial ni de los reclamos dice la clave, la versión ni el bucket de un PDF, a ningún rol: lleva la huella y el tamaño. Vale para leer uno, para los listados y para lo que responden las rutas que cargan, confirman o editan. El concesionario tampoco los ve, porque ninguna pantalla los usa.
  - Cuatro rutas nuevas dan el enlace firmado, de 5 minutos: `GET /bienes/inventarios-iniciales/:id/acta/pdf`, `…/comunicaciones/:comunicacionId/pdf`, `GET /bienes/reclamos/:id/constatacion/pdf` y `…/constatacion/comunicaciones/:comunicacionId/pdf`. Antes no había ninguna forma de bajar estos PDF.
  - Las usan solo el concesionario de la empresa del registro y la CNRT, con el mismo alcance que la lectura. El operador y el subcontratista siguen leyendo el registro y reciben 403 al pedir un PDF: el PDF puede mostrar el documento de quien firmó, que T1-499 reservó y ninguna respuesta lleva. Es el criterio del Acta de TdP en la red, más la CNRT, que nombra la decisión del 2026-12-22. Cada pedido queda en la auditoría (`pedir-enlace-al-pdf`) antes de entregar el enlace: quién, qué documento y hasta cuándo vale, nunca la URL. Es la forma que ya usa el Acta de TdP en la red.
- **Lo que hay que decidir al revisar:** la URL firmada es la del almacén, y una URL firmada de S3 lleva adentro el bucket, la clave y la versión del objeto que abre. O sea que la CNRT no los ve en ninguna lectura, pero sí dentro del enlace que pide. El criterio pide las dos cosas a la vez: que no los vea y que reciba un enlace firmado. Se tomó el enlace que el sistema ya tiene. Para sacarlos también de ahí, la API tendría que servir el archivo por una dirección propia: con una firma suya hace falta un secreto nuevo en la configuración y una ruta sin sesión, y eso es un ADR. El test por rol busca los tres datos en el texto entero de cada lectura; en la respuesta del enlace, comprueba que fuera de la URL solo viene el vencimiento.
- **Qué queda sin cubrir:**
  - No hay tope de enlaces por usuario: cada pedido suma un registro a la auditoría. Contarlos pide una migración. Los enlaces de la red y de la exportación tampoco lo tienen.
  - Se audita el pedido del enlace, no la bajada, que el sistema no ve. Quien tenga la URL baja el PDF hasta que vence.
  - No hay pantalla que use el enlace: no se tocó ninguna y no corresponden los e2e.
- **Asserts que cambian en tests existentes:** ninguno más débil.
  - `src/http/plugin.test.ts`: exigía la lista exacta de rutas; exige la misma más las cuatro nuevas.
  - `src/http/actaDelInventario.test.ts` y `src/http/constatacionDelReclamo.test.ts`: tomaban la clave y la versión de la respuesta y exigían que coincidieran con lo subido, el almacén y la auditoría. Ahora las toman de la fila (`pdfGuardado`), exigen lo mismo, y además que el PDF de la respuesta tenga solo la huella y el tamaño, iguales a los de la fila.
  - `src/http/historialDeLosPdfDelActa.test.ts` y `src/http/verificacionDelInventario.test.ts`: solo cambia de dónde sale la clave (la fila y no la respuesta). Sus asserts quedan igual.
- **Verificación, con Node 24 y dos procesos:** lint, tipos, límites y trazabilidad en verde; `modulos/bienes` completo, `apps/api` y `apps/worker` en verde. En `apps/datos-de-prueba` fallan 8 tests de `cargar.test.ts`, que exigen que un bucket no exista; fallan igual sin este cambio, en el MinIO compartido de la máquina. La corrida completa y la cobertura quedan para el CI.
- **Tests en rojo antes:** los 13 primeros de `src/http/enlacesDeLosPdf.test.ts` y, para la corrección de los roles, seis más. Además se rompieron a propósito, de a una, cuatro reglas (el alcance, auditar antes de entregar, no nombrar la clave en el error y los 5 minutos) y cada una hizo fallar al menos un test.
- **Revisión:** una independiente, con la PR abierta, encontró que cualquier rol que leía el inventario bajaba el PDF del acta con el documento de los firmantes. Se reprodujo y se corrigió: lo prueba un test por rol excluido, sobre los cuatro PDF y con el documento cargado y escrito en el acta.
- **Asserts que cambian en los tests de esta misma PR:** el test que exigía que el operador y el subcontratista bajaran los PDF que podían leer ahora exige 403 (404 fuera de su alcance).

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** al leer el inventario inicial o un reclamo ya no se ve en qué lugar del almacén está guardado cada PDF; queda su huella y su tamaño. Solo el concesionario y la CNRT pueden pedir un enlace de 5 minutos para bajar el acta firmada, el acta de constatación o una constancia de envío; el operador y el subcontratista leen el registro y no bajan el PDF. Cada pedido queda en la auditoría. Antes esos PDF no se podían bajar. En tests que ya estaban, `plugin.test.ts` exigía la lista exacta de rutas y ahora exige la misma más las cuatro nuevas; `actaDelInventario.test.ts`, `constatacionDelReclamo.test.ts`, `historialDeLosPdfDelActa.test.ts` y `verificacionDelInventario.test.ts` tomaban la clave y la versión de la respuesta y ahora las toman de la base.
- **Por qué es sensible:** cambia lo que lee la CNRT (contrato 5.4.2 y 9.6.7). Los PDF nombran a quienes firmaron y a quien constató (Ley 25.326, art. 9), y el del acta puede mostrar el documento de identidad de los firmantes. T1-499 reservó ese dato y ninguna respuesta lo lleva, pero quien baja el PDF lo ve: ahora también la CNRT. En la red, el PDF del Acta de TdP lo baja solo el concesionario.
- **Qué mirar:** el enlace es una dirección del almacén y lleva adentro el nombre del bucket, la clave y la versión de ese PDF. ¿Alcanza con que no salgan en las lecturas, o tampoco pueden estar en el enlace que recibe la CNRT? Y si está bien que la CNRT baje los PDF con el documento de los firmantes a la vista (acá sí, por la decisión del 2026-12-22; en la red no), y que el operador y el subcontratista no bajen ninguno, tampoco el acta de constatación de un reclamo de su ramal.
- **Si está mal:** no se pierde ni se cambia ningún documento. Un enlace entregado vence solo a los 5 minutos y la auditoría dice quién lo pidió, pero lo bajado no se recupera. Que el enlace no nombre el almacén pide una ruta propia de la API para servir el archivo, con su ADR; sumar o sacar un rol es un cambio chico, en una sola función.
