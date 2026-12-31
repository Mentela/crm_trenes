---
id: T1-665
titulo: Ambiente: prioridad alta: la clave de un archivo se anota antes de subirlo
etapa: 1
modulo: modulos/ambiente
estado: hecha
depende: [T1-640]
requisitos: []
requiere_humano: true
---

## Objetivo

Dieciséis flujos de ambiente suben el archivo al almacén, que no se puede vaciar, y después auditan. Si la auditoría está ocupada, el pedido contesta 503, no se guarda nada y el archivo queda sin ninguna fila, registro ni línea del log que lo nombre. Cada reintento sube otra copia. En los puntos cargados sin conexión, el teléfono reintenta solo: con dos envíos rechazados y uno aceptado, de 2 fotos quedaron 6 archivos, 4 de ellos sin nada que los nombre. Una foto puede mostrar personas.

## Criterio de aceptación

- **La clave se anota y se confirma antes de subir,** como `registrarActa` de la red (`modulos/red-ferroviaria/src/aplicacion/actaDeTdP.ts`) o `cargas_de_evidencia` de sucesos. Con la auditoría ocupada no queda en el almacén ningún archivo que nada nombre (test con la cabeza tomada de verdad por otra conexión, contando los objetos del almacén).
- **Un reintento del teléfono usa lo ya subido y no agrega otra copia:** el mismo envío tres veces, con la auditoría ocupada en las dos primeras, deja un solo punto y un archivo por foto (test). Hoy la cola manda siempre la misma `Idempotency-Key` y ningún código del servidor la lee.
- Vale para lo que se carga sin conexión: puntos y pasivos de la línea de base. **Los otros catorce flujos van en T1-676** (ver «Segunda parte: T1-676»): hasta que esté, lo de «antes de cargar datos reales» no está cumplido. Un test recorre los dieciséis, para que uno nuevo no quede afuera.
- Lo que se anotó y no se llegó a usar se puede encontrar: la nota dice cómo.
- Si hace falta una migración, no borra ni reescribe datos.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 9; REQ-PLA-003
- `modulos/ambiente/src/aplicacion/comun.ts` y `evidencias.ts`: casi todos suben por ahí; la foto del cierre de una remediación, directo en `remediaciones.ts`
- `plataforma/ui/src/sinConexion/cola.ts`: la cola que reintenta. No se toca acá

## Notas

- **Sensible, prioridad alta, antes de cargar datos reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 9 (Evidencias que no se pueden borrar).
- Un 503 en el primer envío directo no se encola: la pantalla avisa y deja los datos. Si la persona vuelve a guardar, hoy también sube otra copia. Si para resolverlo hay que cambiar la cola o la pantalla de otro módulo, se dice en la nota y va aparte.
- Comprobado el 2026-12-31 con la base, el almacén y la auditoría tomada de verdad, sobre la rama de la PR #641.
- Pedida por la sesión de revisión al leer la PR #641, 2026-12-31. No la frena.

### Qué se hizo (2026-12-31): la primera de dos partes

La sesión de revisión pidió partirla si no entraba en una PR legible, con lo cargado sin conexión primero. **Esta parte cubre dos de los dieciséis flujos: el alta de un punto y la de un pasivo de la línea de base.** Son los únicos dos que la pantalla encola (`sinConexion: true` en `src/web/modelo.ts`), así que son los que se repiten solos.

**Faltan catorce, para T1-676.** Siguen subiendo antes de auditar y sin anotar:

| Flujo | Dónde sube |
| --- | --- |
| Comunicación a la AC de un pasivo detectado | `pasivosDetectados.ts` |
| Cierre de una remediación (la foto y el documento) | `remediaciones.ts`, dos lugares |
| Inspección | `inspecciones.ts` |
| Evidencia de una acción correctiva | `accionesCorrectivas.ts` |
| Medida de contención de un incidente | `incidentes.ts` |
| Aviso de un derrame | `incidentes.ts` |
| Versión del SGAS | `sgas.ts` |
| Acuse de la presentación del SGAS | `sgas.ts` |
| Acuse de la presentación de la línea de base | `versiones.ts` |
| Licencia | `licencias.ts` |
| Documento de un legajo | `legajos.ts` |
| Gestión social | `gestionSocial.ts` |
| Certificado de un retiro de residuos | `residuos.ts` |
| Documento de un pedido de información | `pedidos.ts` |

Esos catorce no los reintenta el teléfono solo, pero un 503 todavía deja su archivo sin nada que lo nombre. `src/aplicacion/envios.test.ts` los lista uno por uno y falla si aparece otro.

- **Se anota antes de subir.** Migración 0016, dos tablas nuevas, sin tocar datos: `envios_con_archivos` y `cargas_de_archivos`. Se confirman sin auditar, porque tienen que quedar aunque la auditoría esté ocupada. Inalterables; `crm_app` solo lee y agrega. Los otros catorce flujos las pueden usar sin otra migración.
- **El reintento usa lo ya subido.** El envío ya tiene el id del registro y la clave de cada foto. Al repetirse, mira en el almacén qué llegó, comprueba que sea exactamente lo anotado y sube lo que falte.
- **La `Idempotency-Key` vale por persona, por empresa y por contenido.** Con otras fotos, otro orden, otros datos u otra alta: 422 `clave-de-idempotencia-usada`, sin nada de lo guardado antes. La de otra persona u otra empresa se trata como nueva. Tiene que ser un UUID, como el que manda la cola; otra cosa, 400 (antes no se miraba). **No se guarda:** queda su huella y un sello del contenido hecho con ella, que sin la clave no sirve para probar qué decía la descripción.
- **Dos envíos iguales a la vez** comparten ids y claves: el almacén acepta una sola subida por clave y se guarda un solo registro. El que llega mientras el otro se está guardando recibe 503 `envio-en-curso` y no espera, para no retener una conexión. No es un 409 porque la cola da por rechazado todo 4xx.
- **Un proceso que muere** entre anotar y subir, o con parte de las fotos subidas: el reintento completa lo que falta. En el test, el corte se simula haciendo fallar la subida; lo anotado, las fotos y el almacén son de verdad.
- **Una foto que no es una imagen** se rechaza antes de anotar y de subir las demás. Hasta ahora quedaban subidas las anteriores.
- **Una foto que pasa del tamaño máximo,** también, si la app le pasa a ambiente `tamanoMaximoDeArchivo` (optativa, como en bienes y sucesos): con la segunda foto demasiado grande no queda nada anotado ni subido. **La API todavía no la pasa: es T1-677,** que da de alta la próxima PR de plan. Hasta entonces la rechaza el almacén al subirla, y las anteriores quedan subidas, pero anotadas. Un envío ya guardado no se vuelve a medir, por si el máximo bajó después.
- **Un envío ya guardado cuyo registro pasó a un ramal que quien lo mandó no ve** contesta 204, sin cuerpo ni `Location`. Antes daba 404: la cola lo marcaba como rechazado, la persona lo cargaba otra vez y quedaban dos registros y otra copia de las fotos. La cola (`cola.ts`) y la pantalla (`Captura.tsx`) solo miran si la respuesta es un 2xx y no leen el cuerpo, así que lo dan por enviado. La respuesta normal no cambia.
- **Alcance perdido y rol perdido no son lo mismo.** El 204 es solo para quien todavía puede escribir donde dijo que estaba, si fue el registro el que se movió. Quien perdió el rol recibe el 403 de siempre, y quien perdió el ramal que mandó, el 404 de siempre, igual que con una clave nunca usada: no puede volver a cargarlo ahí, así que no lo duplica, y la respuesta no le dice que ya estaba. Le queda como rechazado en el teléfono aunque esté guardado.
- **`envio-en-curso` sale con `Retry-After: 2`, una sola vez:** lo pone el manejador común de la API (PR #667) y la ruta no pone ninguno. Comprobado con la app de la API escuchando de verdad.
- **Lo anotado y no usado se encuentra** con la consulta de `SPEC.md`, «Envíos con archivos»: una carga sin la foto con su mismo id. Dice quién la mandó, cuándo y con qué clave. No hay un aviso automático.
- **Exportación:** las dos tablas salen en la completa y en la de los antecedentes. No hay ninguna columna `reservado` nueva: no llevan textos ni nombres de archivo, solo el id de usuario de quien cargó, como los demás registros.

**Lo que no resuelve:**

- Las fotos que ya quedaron sin nombre antes de este cambio siguen igual.
- **Un 503 en el envío directo, si la persona vuelve a guardar:** `enviarOEncolar` (`plataforma/ui/src/sinConexion/escritura.ts`) genera otra clave en cada llamada, así que sube otra copia. Ahora queda anotada. Para que no se repita, la pantalla tendría que mandar la misma clave: es de `plataforma/ui` y va aparte.
- **Permisos de la credencial de la API sobre el almacén de evidencias,** además de los que ya usa. Los suma al handoff la PR de plan:
  - `s3:GetObjectRetention`, para comprobar que lo ya subido está bloqueado. Sin él, un reintento que encuentra una foto subida contesta 500.
  - `s3:ListBucket` sobre el bucket. Sin él, S3 contesta 403 y no 404 por una clave que falta: el reintento de un envío al que le falta subir una foto contestaría 500 siempre y la cola no avanzaría.

### Segunda parte: T1-676

**Que esta tarea figure hecha no alcanza para cargar datos reales en ambiente: también tiene que estar T1-676.** El criterio de aceptación original pedía los dieciséis flujos; se acotó a los dos que cubre esta PR, y el resto pasa entero a esa tarea.

`pr.mjs` frena una PR de módulo que agrega otra tarea o toca `plan/handoff-cierre.md`: los lleva la PR de plan. **La PR de plan se integra antes que esta,** con:

1. **El alta de T1-676,** «Ambiente: prioridad alta: los otros catorce flujos anotan la clave de un archivo antes de subirlo»: etapa 1, `modulos/ambiente`, lista, `depende: [T1-665]`, `requisitos: []`, `requiere_humano: true`. Sensible, prioridad alta, antes de cargar datos reales, tema 9. Criterio:
   - Los catorce flujos de la tabla de arriba anotan y confirman la clave antes de subir, por `guardarConArchivos` o con las mismas tablas. Con la auditoría ocupada, ninguno deja en el almacén un archivo que nada nombre (un test por ruta para cada flujo, con la cabeza tomada de verdad por otra conexión, contando los objetos del almacén).
   - El mismo envío repetido con la misma `Idempotency-Key` deja un solo registro y un archivo por foto o documento (test por flujo). Sin clave, cada archivo subido queda anotado.
   - En `src/aplicacion/envios.test.ts`, la lista de los que suben sin anotar queda sin ninguno de los catorce.
   - Sin migración; si hiciera falta una, no borra ni reescribe datos. Los asserts existentes no se aflojan. Si no entra en una PR legible, se parte en otra tarea con su id antes de cerrarla.
2. **En `plan/handoff-cierre.md`,** la fila «Antes de cargar datos reales: qué se pierde con la auditoría ocupada» suma T1-676 y dice cinco tareas en lugar de cuatro. Al dar por integrada T1-665, aclara que cubre solo puntos y pasivos.

### Verificación

- Los tests nuevos por ruta (`src/http/enviosRepetidos.test.ts`) se vieron en rojo antes contra el código anterior: con las tablas creadas y sin el resto, fallaban 25 por lo que faltaba. Los de la clave de otra persona ya pasaban, porque nada la leía, y los de `src/db` solo miran la migración. Los de `envio-en-curso` y los de `src/dominio/envios.test.ts` se escribieron después, con el código. La base, el almacén y la auditoría tomada por otra conexión son de verdad, con la API como `crm_app` y un bucket propio que se lista entero.
- Los dos arreglos que pidieron las lecturas independientes (el 204 y el tamaño) tienen su test por ruta, para punto y para pasivo, vistos en rojo sobre `3a569db3`: el reintento daba 404, y con la segunda foto demasiado grande quedaban dos cargas anotadas y la primera foto en el almacén. Ya pasaban, y quedan como control, los de quien perdió el rol o el ramal, el de la API sin `tamanoMaximoDeArchivo` y el del máximo que bajó después.
- **Ningún assert existente cambió.** Una columna `reservado` nueva habría obligado a cambiar dos listas exactas, una de ellas en `apps/worker`: por eso el contenido va sellado con la clave.
- En la primera versión, con Node 24 y dos procesos: `modulos/ambiente` entero (617); de `apps/worker`, la composición y la exportación (268); `apps/api` entero. En `apps/api` la base se reinició en medio de la corrida y se cortaron siete archivos (conexión rechazada, ningún assert): repetidos, pasaron (163). También lint, límites, trazabilidad y los tipos de ambiente, API, worker y web. Con los arreglos y desarrollo unido se repitieron `modulos/ambiente` entero y los tests de `apps/api` y `apps/worker` que lo usan. La corrida completa de `pnpm verificar` queda para el CI.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** alta
- **Qué cambió:** Cuando alguien carga un punto o un pasivo de la línea de base con fotos, el sistema anota qué fotos va a subir antes de subirlas. Si algo falla y el teléfono manda lo mismo otra vez, usa las fotos que ya habían llegado en lugar de subir otra copia, y nunca crea dos registros. Si con el mismo identificador de envío llega otra cosa, la rechaza. Si el registro ya se había guardado y alguien lo pasó a un ramal que esa persona no ve, el teléfono lo da por enviado sin mostrarle nada.
- **Por qué es sensible:** El almacén de fotos no permite borrar nada durante toda la concesión y una foto puede mostrar personas (Ley 25.326, art. 9). Antes, con dos envíos rechazados y uno aceptado, de dos fotos quedaban seis archivos, y nadie podía saber qué eran cuatro de ellos.
- **Qué mirar:** Esta es la primera parte: cubre lo que se carga desde el teléfono sin conexión. Faltan, en la tarea T1-676, otras catorce cargas de ambiente (inspecciones, incidentes, licencias, legajos y las demás de la lista de arriba), donde un archivo todavía puede quedar sin nada que lo nombre. ¿Está hecha T1-676 antes de cargar los datos reales? Además, una foto que se subió y nunca se usó no se puede borrar: ahora se sabe cuál es, de quién y de cuándo, pero hay que buscarla con una consulta, porque el sistema no avisa. ¿Hace falta un aviso? Dos cosas más, antes de usarlo de verdad: que la API le pase a ambiente el tamaño máximo de una foto (T1-677), porque hasta entonces una foto demasiado grande se rechaza con las anteriores ya subidas; y que la credencial del almacén tenga los permisos `s3:GetObjectRetention` y `s3:ListBucket`, porque sin ellos los reintentos fallan.
- **Si está mal:** Un punto o un pasivo podría quedar pendiente en el teléfono o figurar como rechazado, y habría que volver a cargarlo. Lo cargado sin conexión no se pierde: sigue en el teléfono hasta que el sistema lo acepta o la persona lo descarta. Nada de lo ya guardado cambia: solo se agregaron dos tablas.
