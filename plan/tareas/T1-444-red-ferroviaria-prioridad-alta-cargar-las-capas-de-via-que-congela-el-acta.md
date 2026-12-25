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
- **Hecho:** cargan `POST /red/carga-inicial/anexo-iii`, `activos-lineales`, `segmentos-de-capa` y `clase-de-via-recibida`; corrige `POST /red/correcciones/segmentos-de-capa`; `GET /red/segmentos-de-capa` da los segmentos de un ramal con la versión que pide una corrección. La migración es la `0022-correcciones-de-capas.sql`.
- **Cómo corrige:** una versión mal cargada queda en la tabla marcada como reemplazada y otra ocupa sus días. La base rechaza el reemplazo que deje un día sin versión. Es otro mecanismo que el de T1-419, porque los segmentos ya guardaban versiones enteras. Los dos casos y el motivo son los mismos.
- **Quién confirma:** una carga o una corrección no pide que la confirme otro usuario, igual que en T1-379 y T1-419. El control de otra persona es el del acta.
- **Reglas agregadas, además del criterio:** la clase recibida no admite «cambió tal día», porque es la del inventario inicial. Subir la velocidad o la carga por eje desde un día pide el acto que lo autoriza (anexo IV 5.2). Si la suba se registra como «mal cargado», alcanza con el motivo.
- **Progresivas:** se controla que las dos de cada segmento caigan en un tramo del ramal, no los km del medio, porque los listados dejan huecos entre tramos. En una importación, la fila que no cumple sale rechazada en el informe. El control va solo en las rutas: `importarAnexoIII` e `importarActivosLineales` llamados sin la opción siguen como estaban.
- **Km sin dato antes de confirmar:** los de clase recibida, velocidad y carga por eje cuentan todos los tramos que se congelan; los de superestructura siguen contando solo la red operativa. El anexo III de Belgrano no imprime la carga por eje: esa línea va a mostrar esos km hasta que se carguen por segmento.
- **Límites conocidos.** Con el acta confirmada no se agrega ni se parte un segmento: solo se corrigen los que hay. Un segmento tampoco se da de baja por una ruta. Corregir la intervención y el régimen queda afuera, porque no van en el inventario congelado. Un acta pendiente registrada antes de esta versión responde 409 al confirmar y hay que registrarla de nuevo, porque su huella no contaba las capas.
- **Requisitos:** REQ-RED-008, REQ-RED-009, REQ-RED-011 y REQ-RED-022 ya estaban en `hecho`. REQ-RED-010 sigue `pendiente`: esta tarea cubre la carga, la vigencia y el acto de un aumento, pero faltan el RTV que lo decide y las precauciones de BOL en la consulta.
- **Asserts cambiados** (los tres se amplían, ninguno se afloja):
  - `modulos/red-ferroviaria/src/http/cargaInicial.test.ts`, la lista exacta de rutas que escriben: exigía 21 y ahora exige esas 21 y las cinco nuevas.
  - `modulos/red-ferroviaria/src/http/rutas.test.ts`, la lista exacta de rutas que leen: exigía las que había y ahora también `/red/segmentos-de-capa`.
  - `modulos/red-ferroviaria/src/http/actaDeTdP.test.ts`, el `seCongela` exacto: `sinDato` exigía tres datos y ahora exige esos tres y los km sin clase recibida, sin velocidad y sin carga por eje. En el mismo archivo, la lista de altas y correcciones que frenan el acta suma las de las capas.
- **Verificación local:** lint, tipos (con `--workspace-concurrency=1`), límites, trazabilidad, los tests de `modulos/red-ferroviaria` y los de la red en `apps/api` y `apps/worker`, en verde. La corrida completa con cobertura queda para el CI. No se tocó ninguna pantalla y no se corrió e2e. Los tests no se escribieron todos antes que el código. Se comprobó en rojo el de la corrección que va y vuelve, sacando las capas de la huella del acta.
- **Revisión:** en esta sesión no había herramienta para lanzar revisores aparte. Los roles de código y de seguridad los aplicó el mismo agente que escribió el cambio, así que falta una mirada independiente.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** El concesionario puede cargar y corregir la clase de vía, la velocidad, la carga por eje y la superestructura, que son las capas que congela el Acta de TdP. La Clase de Vía recibida se carga aparte y con su fundamento. Al corregir elige entre «estaba mal cargado», que vale desde el principio, y «cambió tal día». Lo que decía antes queda guardado. Antes de confirmar el acta se ven los km sin clase recibida, sin velocidad y sin carga por eje, y cualquier carga o corrección de estas capas que rija ese día obliga a registrar el acta de nuevo.
  Asserts cambiados: en `modulos/red-ferroviaria/src/http/cargaInicial.test.ts`, la lista de rutas que escriben exigía 21 y ahora exige esas 21 y cinco nuevas; en `modulos/red-ferroviaria/src/http/rutas.test.ts`, la lista de rutas que leen suma `/red/segmentos-de-capa`; en `modulos/red-ferroviaria/src/http/actaDeTdP.test.ts`, lo que se ve sin dato exigía tres datos y ahora exige esos tres y los tres de km nuevos.
- **Por qué es sensible:** La Clase de Vía recibida es la que hay que mantener los dos primeros años (contrato 9.6.7). La que falte o esté mal al confirmar el acta queda así en el inventario congelado, y eso no tiene vuelta atrás. El sistema muestra los km que faltan, pero no impide confirmar.
- **Qué mirar:** Después del acta, la clase recibida todavía se puede corregir como «mal cargada», con motivo y sin acto de la Autoridad de Control. El inventario congelado no cambia, pero la clase que hay que mantener se calcula con la corregida. ¿Está bien así, o después del acta tiene que valer solo la congelada?
- **Si está mal:** La clase que hay que mantener puede quedar distinta de la que figura en el acta, y la brecha de esos km se mediría contra un valor equivocado. Se corrige con otra corrección, y las dos quedan en la historia y en la auditoría. Lo congelado no se puede corregir.
