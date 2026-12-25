---
id: T1-434
titulo: Red ferroviaria: prioridad alta: correr un tramo no deja colgado lo que tiene encima
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-379]
requisitos: [REQ-RED-003, REQ-RED-006]
requiere_humano: true
---

## Objetivo

Corregir las progresivas mueve el tramo, pero los responsables, las estaciones, los pasos a nivel y las obras van por ramal y km, y quedan en los km viejos. Ejemplo: un tramo del km 10 al 20, a cargo de un subcontratista, pasa a 15 a 25. Los km 20 a 25 quedan a cargo del concesionario sin aviso, y los km 10 a 15, asignados fuera de la red. **Tiene que estar antes de la primera toma de posesión** (condición de la sesión de revisión para la PR #442).

## Criterio de aceptación

- Si la corrección cambia los km de vía que cubre una asignación de responsable, o deja una estación, un paso a nivel o una obra de arte fuera de todo tramo, responde 409 con la lista. No mueve nada en silencio.
- Un test por cada tipo de elemento y otro con un tramo invertido.
- Un tramo sin nada encima se sigue pudiendo correr, con test.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.2.10.2 y 21.1; REQ-RED-003 y REQ-RED-006.

## Notas

- **Sensible, prioridad alta:** quién es responsable de un tramo decide qué ve un subcontratista.
- Pedida por la sesión de revisión en la PR #442, 2026-12-24. Mientras no esté, rige la instrucción de operación del [handoff](../handoff-cierre.md), sección c.
- **Qué se hizo:** `POST /red/correcciones/progresivas` responde 409 `tramo-con-elementos-encima`, con la lista en `errores`, y no guarda nada si al correr el tramo una asignación de responsable pasa a cubrir otra vía, o una estación, un paso a nivel o una obra de arte queda fuera de todo tramo. La regla vive en `cambiarProgresivas`, así que vale también para quien lo llame sin la ruta. No hay migración, ruta ni evento nuevos.
- **Plan seguido:** la decisión pura en `src/dominio/elementosEncima.ts`, la lectura en `src/aplicacion/elementosEncima.ts` y los tests por ruta en `src/http/correrUnTramo.test.ts`.
- **Responsables:** se compara la vía, no solo los números. Lo que la asignación cubre hoy se lleva a las progresivas nuevas y tiene que coincidir con sus km. Por eso frena también una asignación del km 12 al 14 si el tramo pasa de 10 a 20 a 11 a 21, aunque siga adentro. Invertir el sentido no frena a la que cubre el tramo entero, y sí a la que cubre una parte. Cuenta también la que hoy no cubre el tramo y pasaría a cubrirlo.
- **Estaciones, pasos y obras:** cuentan los extremos, y lo del km que comparten dos tramos contiguos alcanza con que quede en uno.
- **Todos los días:** se mira el primer día de las progresivas nuevas y cada día posterior en que empieza una asignación, una estación, un paso, una obra o un km corregido, o termina otro tramo del ramal. Una estación dada de baja, o una asignación terminada después de ese primer día, cuenta aunque hoy ya no rija. El mensaje dice desde qué día.
- **La lista no lleva nombres:** cada elemento va con su tipo, su id y su km. La denominación de un paso puede llevar el nombre de una persona, y la empresa tampoco va.
- **Dos pedidos a la vez:** toda carga y toda corrección por ruta toma primero el candado del Acta de TdP de la línea (T1-421), y el control lee después de tomarlo. No hizo falta otro candado. El test retiene ese candado desde otra conexión y suelta los dos pedidos en cada orden: si entra primero la asignación, el tramo recibe 409; si entra primero el tramo, la asignación recibe 422 porque ya no cae en la red. El cierre de cruces del worker no toma ese candado, pero solo da de baja pasos.
- **Qué más va por ramal y km en el módulo, y no se controla:**
  - Una estación, un paso o una obra que sigue dentro de algún tramo con un km que ya no es el suyo (el km 17, si el tramo pasa de 10 a 20 a 15 a 25). El criterio pide lo que queda fuera de todo tramo, y el sistema no puede saber si ese km ya se corrigió. **No sale en ningún aviso.**
  - Las capas de la vía (clase, velocidad, carga por eje y superestructura). El criterio no las nombra, y frenar por ellas trabaría todo: sus km solo se corrigen dentro de los tramos que rigen ese día (`exigirDentroDelRamal`), así que si los km nuevos no caen en el tramo viejo no se podría mover primero ni el tramo ni la capa. **Quedan en los km viejos y sin aviso**, también la clase recibida (contrato 9.6.7). Hace falta otra tarea que corra juntos el tramo y sus capas, y conviene decidirla antes de la primera toma de posesión.
  - Las zonas de vía, la jurisdicción, los desvíos particulares y los otros activos: hoy ninguna ruta los carga (T1-447 pide las dos primeras).
  - El eje, que va por ramal entero, y los límites de un patio, que no se pueden corregir (T1-420). El km del patio sí se controla, como el de toda estación.
  - Los límites de la concesión ya tenían su control: el tramo no los cruza ni cambia de lado.
  - Los sucesos, los bienes y lo demás que otros módulos guardan por ramal y km: están fuera de esta tarea.
- **Lo que un operador todavía no puede hacer:** un tramo con una asignación que cambiaría de vía no se corre hasta dar de baja la asignación, y esa baja no tiene ruta (T1-422). El camino completo (baja, correr, volver a asignar) está probado con el caso de uso de la baja. El 409 y el OpenAPI dicen que lo que no se puede corregir desde ese día obliga a correr el tramo desde uno posterior; el detalle está en `SPEC.md`, «Cómo se sigue»:
  - **Una estación cuya última versión de km empieza ese día o después**, o una asignación que empieza ese día o después: se corrige desde el día siguiente a ese inicio y el tramo se corre desde ese día. Está probado.
  - **Lo que ya terminó** (una estación, un paso o una obra dados de baja, o una asignación con fecha de fin) no se corrige: el tramo se corre desde ese fin. T1-422 tiene que permitir adelantar el de una asignación.
  - **Lo que empieza después de hoy:** ninguna corrección admite una fecha futura, así que hay que esperar.
  - **Un patio cuyo km nuevo no entra en sus límites viejos** espera a T1-420.
- **Varios tramos seguidos** se corren de a uno, empezando por el que está del lado hacia el que se corren, y corrigiendo solo lo que lista cada 409. Está probado. Quien corrige antes todas las estaciones del ramal traba los dos tramos: desde ese día no hay forma de volver una estación atrás. Hay que volverla a su km viejo desde un día posterior y correr los tramos desde ese otro día.
- **Solo mira al correr el tramo.** Cargar después una estación, un paso o una obra fuera de los tramos se sigue aceptando. Asignar un responsable desde antes del cambio controla los km solo del día en que empieza: puede quedar colgado desde el día del cambio. Es otra operación y necesita otra tarea.
- **La instrucción de operación de `plan/handoff-cierre.md`** (revisar qué tiene encima un tramo antes de corregirlo) queda cubierta en lo que nombra (responsables, estaciones, pasos y obras fuera de los tramos). Conviene cambiarla por la de las capas y los puntos que siguen adentro; esta tarea no toca ese archivo. Lo que ve un subcontratista se decide hoy por ramal entero (`ramalesAsignados`): correr un tramo no le cambiaba los ramales que ve, sino quién figura a cargo de cada km.
- **Asserts que cambian en tests existentes:** ninguno.
- **Verificación:** los primeros 20 tests de `correrUnTramo.test.ts`, por ruta y con `crm_app`, se vieron antes del código: 17 en rojo, y los otros 3 comprueban lo que se tiene que seguir aceptando. Seis partes del código rotas a propósito (los días del medio, la baja del tramo de al lado, el km corregido de un paso y el de una estación, la traducción de la vía y el extremo) hicieron fallar cada una al menos un test. Por separado y en verde: lint, tipos, límites, trazabilidad y `modulos/red-ferroviaria` completo (114 archivos, 1075 tests). `apps/datos-de-prueba` no corre tramos y no se corrió. La corrida completa con cobertura queda para el CI.
- **Revisión:** dos revisores en contexto limpio, de código y de seguridad, sobre 6aece1a. No encontraron un caso que el control deje pasar. Encontraron tres en que el 409 mandaba a hacer algo que el sistema rechaza, o la nota no lo decía: los de arriba. Se corrigieron los textos y se sumó un test. Después la sesión de revisión, con tres revisores más sobre 40f7f89, pidió cuatro tests que faltaban y aclarar los textos, sobre todo el orden de varios tramos seguidos. La lógica no cambió. Se sumaron cinco tests; sacar cada condición que cuidan los cuatro pedidos hace fallar el suyo.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** Al corregir los km de un tramo, el sistema mira qué tiene encima, todos los días en que regirían los km nuevos. Si un responsable de mantenimiento o de circulación pasaría a cubrir otra vía, o una estación, un paso a nivel o una obra de arte quedaría fuera de todo tramo, lo rechaza con la lista y no guarda nada. Antes lo aceptaba sin aviso. Las capas de la vía (clase, velocidad, carga por eje y superestructura) no se miran y quedan en los km viejos.
- **Por qué es sensible:** Los km dicen quién está a cargo de cada parte de la vía (contrato 21.1), y el Acta de Toma de Posesión congela los tramos, los pasos a nivel, las obras de arte y las capas con el km que tienen ese día (contrato 5.4.2 y 9.6.7).
- **Qué mirar:** ¿Alcanza, para la primera toma de posesión, con frenar por responsables, estaciones, pasos a nivel y obras de arte, y dejar para otra tarea que las capas de la vía, entre ellas la clase recibida, se corran junto con el tramo?
- **Si está mal:** Si el control dejara pasar un caso, unos km figurarían a cargo de quien no corresponde, o un paso o una obra quedaría en un km fuera de la red; si el acta se confirma así, la copia congelada no cambia al corregir después la red. Con las capas eso ya puede pasar: después de correr un tramo, la clase que figura en un km es la de otra parte de la vía hasta que se corrija cada segmento. Si rechazara de más, el tramo sigue con los km viejos; hoy pasa siempre que una asignación cambiaría de vía, porque darla de baja todavía no tiene ruta. Con una asignación a plazo fijo pasa hasta que venza, y con una estación que empezó después de la fecha del acto, el tramo solo se puede correr desde el día siguiente a ese inicio. Con varios tramos seguidos, si se corrigen antes todas las estaciones del ramal, ninguno se puede correr desde ese día: hay que volver esas estaciones a su km viejo desde un día posterior y correr los tramos desde ahí, y en los días del medio las estaciones quedan con los km nuevos y los tramos con los viejos.
