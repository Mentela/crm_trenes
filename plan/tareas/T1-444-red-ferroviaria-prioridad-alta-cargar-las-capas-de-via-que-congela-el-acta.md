---
id: T1-444
titulo: Red ferroviaria: prioridad alta: cargar las capas de vía que congela el acta
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-379, T1-421]
requisitos: [REQ-RED-008, REQ-RED-009, REQ-RED-010, REQ-RED-011, REQ-RED-022]
requiere_humano: true
---

## Objetivo

El Acta de TdP congela cuatro capas de la vía: clase, velocidad, carga por eje y superestructura (`CAPAS_DEL_INVENTARIO`). Existen en la base y tienen sus casos de uso, pero ninguna ruta las carga. La línea se congelaría sin su Clase de Vía recibida, que es lo que hay que mantener los dos primeros años, y eso no tiene vuelta atrás. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- El rol `concesionario` con alcance sobre la línea importa por ruta el anexo III (`importarAnexoIII`) y el listado de activos lineales (`importarActivosLineales`), con su informe de carga. Repetir un archivo no duplica nada.
- Se carga y se corrige por ruta un segmento de cada una de las cuatro capas. La Clase de Vía recibida va aparte, con su fundamento: el anexo III no la trae. La recibida, la actual y la exigida no se confunden, y la exigida no cambia sin el acto.
- Una corrección distingue «estaba mal cargado», que vale desde el principio, de «cambió tal día». Motivo obligatorio (422 si falta). Nada se pisa ni se borra, y la lectura a una fecha da lo que regía ese día, con test.
- Una progresiva fuera del ramal, dos segmentos encimados de la misma capa y vía o un valor desconocido se rechazan. Los demás roles solo leen (403). No hay ruta `DELETE`.
- Lo que se ve antes de confirmar el acta (`seCongela.sinDato`, [T1-421](T1-421-red-ferroviaria-prioridad-alta-registrar-el-acta-de-toma-de-posesion-con-confirmacion-de-otro-usuario.md)) suma los km sin clase recibida, sin velocidad y sin carga por eje. Hoy solo cuenta los de superestructura.
- Una carga o una corrección de una capa que rige el día del acta, hecha después de registrarla, frena la confirmación con 409. Después de confirmada, la carga inicial responde 409 y una corrección no cambia lo congelado, con test.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; técnico anexo III, p. 511 a 531; REQ-RED-008 a REQ-RED-011 y REQ-RED-022.

## Notas

- **Sensible, prioridad alta:** la Clase de Vía recibida es el dato central del escudo del 9.6.7.
- Si no entra en una PR revisable, se parte por capas, sin dar por cumplida la condición del handoff hasta que estén las cuatro.
- Las zonas y la jurisdicción van en [T1-447](T1-447-red-ferroviaria-cargar-zonas-de-via-y-jurisdiccion-por-una-ruta.md): no entran en el inventario congelado.
- Pedida por la sesión de revisión en las PR #457 y #461, 2026-12-24.
- **Plan:** se hizo en este orden: tabla, regla pura, casos de uso y rutas, acta, documentación. Entraron las cuatro capas en una sola PR.
- **Hecho:** cargan `POST /red/carga-inicial/anexo-iii`, `activos-lineales`, `segmentos-de-capa` y `clase-de-via-recibida`; corrigen `POST /red/correcciones/segmentos-de-capa` e `inicio-de-importaciones`; `GET /red/segmentos-de-capa` da los segmentos de un ramal con la versión que pide una corrección. La migración es la `0022-correcciones-de-capas.sql`.
- **Cómo corrige:** una versión mal cargada queda en la tabla marcada como reemplazada y otra ocupa sus días. La base rechaza el reemplazo que deje un día sin versión, salvo los de antes de un inicio corregido. Es otro mecanismo que el de T1-419, porque los segmentos ya guardaban versiones enteras. Los dos casos y el motivo son los mismos.
- **Quién confirma:** una carga o una corrección no pide que la confirme otro usuario, igual que en T1-379 y T1-419. El control de otra persona es el del acta.
- **Reglas agregadas, además del criterio:** la clase recibida no admite «cambió tal día», porque es la del inventario inicial. Subir la velocidad o la carga por eje desde un día pide el acto que lo autoriza (anexo IV 5.2). Si la suba se registra como «mal cargado» desde el inicio del segmento, alcanza con el motivo.
- **El acto no se esquiva (revisión de la PR #467):** también lo pide mover los km, la vía o el inicio de un segmento con clase exigida, y la base lo controla. En velocidad y carga por eje lo pide extender los km o cambiar la vía desde un día, y subir como «mal cargado» lo que había empezado con un cambio. Se cerró además el mismo resultado en dos pasos: achicar un segmento y cargar otro en el hueco pide el acto en el alta, y por la importación del anexo III la fila se rechaza en el informe. Para saberlo se miran también las versiones reemplazadas, así que en algún caso raro puede pedir el acto de más. La base no controla el caso de dos pasos ni la velocidad: eso queda en la aplicación.
- **Fecha de inicio (revisión de la PR #467):** una carga o una importación de las capas no rige desde después de hoy. No se encontró una fuente del pliego que pida cargar una capa a futuro. El inicio mal cargado se corrige con el campo `inicio`, un segmento por vez, o la importación entera con `inicio-de-importaciones`, que mueve solo los segmentos que empiezan en la fecha equivocada. Las que traen la exigida piden el acto, así que corregir la fecha del anexo III lo pide siempre. Las otras importaciones de la carga inicial (ramales, pasos a nivel) siguen admitiendo una fecha futura, como en T1-379.
- **Huella del acta (revisión de la PR #467):** cuenta lo que dice cada segmento y su cambio, en lugar del id de la versión. Un cambio posterior al día del acta sobre una versión que ya terminaba ya no frena la confirmación.
- **Progresivas:** se controla que las dos de cada segmento caigan en un tramo del ramal, no los km del medio, porque los listados dejan huecos entre tramos. En una importación, la fila que no cumple sale rechazada en el informe. El control va solo en las rutas: `importarAnexoIII` e `importarActivosLineales` llamados sin la opción siguen como estaban.
- **Km sin dato antes de confirmar:** los de clase recibida, velocidad y carga por eje cuentan todos los tramos que se congelan; los de superestructura siguen contando solo la red operativa. El anexo III de Belgrano no imprime la carga por eje: esa línea va a mostrar esos km hasta que se carguen por segmento.
- **Límites conocidos.** Con el acta confirmada no se agrega ni se parte un segmento: solo se corrigen los que hay. Un segmento tampoco se da de baja por una ruta. Corregir la intervención y el régimen queda afuera, porque no van en el inventario congelado; la intervención solo cambia de inicio con su importación. Corregir el inicio para adelante deja sin efecto los cambios anteriores a la fecha nueva: quedan guardados, y se vuelven a cargar si hacen falta. Una importación con el inicio corregido sigue mostrando su `vigenteDesde` original en `GET /red/importaciones`. Un acta pendiente registrada antes de esta versión responde 409 al confirmar y hay que registrarla de nuevo, porque su huella no contaba las capas.
- **Requisitos:** REQ-RED-008, REQ-RED-009, REQ-RED-011 y REQ-RED-022 ya estaban en `hecho`. REQ-RED-010 sigue `pendiente`: esta tarea cubre la carga, la vigencia y el acto de un aumento, pero faltan el RTV que lo decide y las precauciones de BOL en la consulta.
- **Asserts cambiados** (los tres se amplían, ninguno se afloja):
  - `modulos/red-ferroviaria/src/http/cargaInicial.test.ts`, la lista exacta de rutas que escriben: exigía 21 y ahora exige esas 21 y las seis nuevas.
  - `modulos/red-ferroviaria/src/http/rutas.test.ts`, la lista exacta de rutas que leen: exigía las que había y ahora también `/red/segmentos-de-capa`.
  - `modulos/red-ferroviaria/src/http/actaDeTdP.test.ts`, el `seCongela` exacto: `sinDato` exigía tres datos y ahora exige esos tres y los km sin clase recibida, sin velocidad y sin carga por eje. En el mismo archivo, la lista de altas y correcciones que frenan el acta suma las de las capas, y el caso de lo que no frena suma un cambio posterior al acta sobre una versión con baja.
- **Verificación local:** lint, tipos (con `--workspace-concurrency=1`), límites, trazabilidad, los tests de `modulos/red-ferroviaria` y los de la red en `apps/api` y `apps/worker`, en verde. La corrida completa con cobertura queda para el CI. No se tocó ninguna pantalla y no se corrió e2e. Los tests no se escribieron todos antes que el código. Se comprobó en rojo el de la corrección que va y vuelve, sacando las capas de la huella del acta. Los de la revisión de la PR #467 (`correccionesDeCapas.test.ts` en `src/http`) se vieron en rojo antes de corregir, y el de la huella, volviendo a contar el id. Los agregados en `src/dominio` y `src/db` se escribieron después del código. Corregir el inicio de una importación de 427 filas (1708 segmentos) tardó unos 3 segundos en local.
- **Revisión:** en esta sesión no había herramienta para lanzar revisores aparte. Los roles de código y de seguridad los aplicó el mismo agente que escribió el cambio, así que hizo falta una mirada independiente: la dio la revisión de la PR #467, y lo corregido todavía no tiene otra.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** El concesionario puede cargar y corregir la clase de vía, la velocidad, la carga por eje y la superestructura, que son las capas que congela el Acta de TdP. La Clase de Vía recibida se carga aparte y con su fundamento. Al corregir elige entre «estaba mal cargado», que vale desde el principio, y «cambió tal día». Lo que decía antes queda guardado. También puede corregir desde cuándo rige un segmento, o una importación entera cargada con otra fecha. Nada de esto cambia la clase exigida sin el acto de la Autoridad de Control: tampoco moviendo los km, la vía o la fecha, ni achicando un segmento para cargar otro en el hueco. Antes de confirmar el acta se ven los km sin clase recibida, sin velocidad y sin carga por eje, y cualquier carga o corrección de estas capas que rija ese día obliga a registrar el acta de nuevo.
  Asserts cambiados: en `modulos/red-ferroviaria/src/http/cargaInicial.test.ts`, la lista de rutas que escriben exigía 21 y ahora exige esas 21 y seis nuevas; en `modulos/red-ferroviaria/src/http/rutas.test.ts`, la lista de rutas que leen suma `/red/segmentos-de-capa`; en `modulos/red-ferroviaria/src/http/actaDeTdP.test.ts`, lo que se ve sin dato exigía tres datos y ahora exige esos tres y los tres de km nuevos.
- **Por qué es sensible:** La Clase de Vía recibida es la que hay que mantener los dos primeros años (contrato 9.6.7). La que falte o esté mal al confirmar el acta queda así en el inventario congelado, y eso no tiene vuelta atrás. El sistema muestra los km que faltan, pero no impide confirmar.
- **Qué mirar:** Después del acta, la clase recibida todavía se puede corregir como «mal cargada», con motivo y sin acto de la Autoridad de Control. El inventario congelado no cambia, pero la clase que hay que mantener se calcula con la corregida. ¿Está bien así, o después del acta tiene que valer solo la congelada? Una velocidad o una carga por eje «mal cargada» desde el inicio también se sube solo con el motivo: ¿alcanza? Y corregir la fecha de una importación del anexo III pide un acto de la Autoridad de Control, aunque sea un error de tipeo: ¿es lo que se quiere?
- **Si está mal:** La clase que hay que mantener puede quedar distinta de la que figura en el acta, y la brecha de esos km se mediría contra un valor equivocado. Se corrige con otra corrección, y las dos quedan en la historia y en la auditoría. Lo congelado no se puede corregir.
