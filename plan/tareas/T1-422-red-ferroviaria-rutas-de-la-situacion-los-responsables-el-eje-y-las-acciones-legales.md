---
id: T1-422
titulo: Red ferroviaria: prioridad alta: rutas para cambiar la situación, los responsables y el eje, y registrar acciones legales
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-379]
requisitos: [REQ-RED-005, REQ-RED-006, REQ-RED-014, REQ-RED-024]
requiere_humano: true
---

## Objetivo

La situación de un tramo, su responsable de mantenimiento o circulación y el eje de un ramal solo se cargan por la carga inicial ([T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md)), que se cierra con el Acta de TdP. Las acciones legales contra un paso no autorizado no tienen ninguna ruta. Son cosas que cambian durante toda la concesión: sin rutas, un tramo no se puede clausurar ni asignar a un subcontratista, y un paso no autorizado sigue expuesto a la multa aunque la acción legal se haya iniciado. **Tiene que estar antes de la primera toma de posesión** (condición de la sesión de revisión para la PR #443).

## Criterio de aceptación

- Rutas sobre los casos de uso que ya existen: `cambiarSituacion`, `asignarResponsable`, `darDeBajaResponsable`, `registrarEjeDeRamal` y `registrarAccionLegalDePaso`. Valen antes y después del Acta de TdP.
- La situación lleva fecha, causa y acto. Un tramo no operativo pasa a «en operación» solo con la habilitación de la obra que lo rehabilita (REQ-RED-005).
- Asignar un tramo a un subcontratista exige la autorización del Concedente registrada (REQ-RED-006): sin ella, 422.
- La baja de una asignación a plazo fijo puede adelantar su fin, con motivo y auditoría, sin borrar el fin anterior. Alargarlo no entra: eso es otra asignación. Hoy `darDeBajaResponsable` la rechaza porque ya tiene fecha de fin, y el tramo no se puede correr hasta que venza (T1-434).
- Una asignación de responsable cargada por error se puede anular antes del Acta de TdP, y no solo terminar: con motivo, sin borrarla, y no cuenta a ninguna fecha. Con un acta registrada o pendiente, 409.
- Un responsable asignado desde antes de un corrimiento ya registrado, con el que esos km pasan a ser otra vía, se rechaza y dice que se cargue en dos asignaciones: una hasta el corrimiento y otra desde ahí. Ejemplo: tramo invertido el 01-05, asignación 0 a 7 desde el 30-04. Un test por ruta, en rojo antes, que además muestre que las dos asignaciones que propone el mensaje se pueden cargar. Vale también para la carga inicial, sin romper lo que ya se acepta cuando no hay corrimiento en el medio. El límite del `SPEC.md` que nombra estación, paso y obra nombra también al responsable.
- La acción legal lleva fecha, tipo y constancia, y saca el paso del listado de exposición desde su fecha.
- Escribe solo el rol `concesionario`, con alcance sobre la línea o el ramal; los demás solo leen (403). Nunca se borra: los cambios van por vigencia. No cambian la extensión ni el inventario congelado, con test.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.4, 21.1 y 21.2; anexo IV 5.3.3; REQ-RED-005, REQ-RED-006, REQ-RED-014 y REQ-RED-024.

## Notas

- **Sensible, prioridad alta:** quién es responsable de un tramo decide qué ve un subcontratista (contrato 7.2.10.2).
- El plazo fijo lo sumó la sesión de revisión en la PR #520, 2026-12-25.
- Seguimiento de la PR #442. La baja de un paso a nivel y la afectación de tramos van en [T1-382](T1-382-red-ferroviaria-rutas-de-los-cambios-de-extension-con-acto-y-confirmacion.md).
- El criterio del responsable y el corrimiento lo sumó la sesión de revisión en la PR #609, 2026-12-29: hasta ahora se aceptaba, y desde el día del corrimiento la asignación quedaba en otra vía. **Corrige la nota de T1-508**, que en «Qué queda sin cumplir o sin probar» dice que una asignación desde antes de un cambio de progresivas, cuyos km después son de otra vía, se acepta: ya no, vale lo de acá. Ese archivo no se toca porque una PR de tarea que cambia el de otra espera a una persona (`herramientas/pr.mjs`). La descripción de la PR #613 no se puede editar y dice que se corrigió ahí: vale esta nota.

### Qué se hizo

- **Rutas nuevas:** `POST /red/cambios/situaciones`, `/responsables`, `/bajas-de-responsables`, `/ejes` y `/acciones-legales-de-pasos-a-nivel`, antes y después del Acta de TdP; y `POST /red/carga-inicial/anulaciones-de-responsables`, solo hasta el acta. Siguen las reglas de las correcciones: rol `concesionario` con alcance, `motivo`, y nada desde después de hoy. No piden la confirmación de otro usuario porque hoy solo el acta la pide.
- **Motivo:** la acción legal no lo lleva: la respalda su constancia.
- **Km leídos:** asignar un responsable y cambiar el eje por las rutas nuevas piden `numeracion` y responden 409 `numeracion-concurrente`, con el candado de la línea tomado (T1-560).
- **Corrimiento en el medio:** 422 `responsable-cambia-de-via` por las dos rutas de asignar. El mensaje da los km y las fechas de cada asignación; el test las toma del mensaje y las carga. Con más de un tramo o de un corrimiento pueden ser más de dos. No frena si los km siguen siendo la misma vía. Usa la misma cuenta que frena correr un tramo con una asignación encima (T1-434).
- **Fin de una asignación:** la baja adelanta uno que ya estaba, con motivo. El anterior queda en `fines_adelantados_de_responsables`, y la base no deja mover el fin sin esa fila ni alargarlo.
- **Anular:** la fila queda marcada con su cambio y ninguna lectura la cuenta a ninguna fecha, tampoco la que decide qué ve un subcontratista. Sale en `GET /red/bajas-y-correcciones`, para quien confirma el acta. Publica `red-ferroviaria.responsable-anulado`, sin el motivo.
- **Sin delatar:** en las seis rutas, quien tiene la línea o el ramal restringido recibe el mismo 403 por lo ajeno y por lo que no existe.
- **Datos de personas (Ley 25.326):** la causa y los fundamentos de situación, responsables y eje salen «[reservado]» en sus eventos, también en los de la carga inicial. Siguen en la auditoría. El tipo y la constancia de la acción legal van a la tabla de textos, tienen tope de 200 y 500 caracteres y la respuesta no los trae.
- **Migración `0030`:** una tabla, una columna y sus controles. No toca ninguna fila; `crm_app` recibe leer y agregar en la tabla nueva.

### Asserts existentes que cambian

Ninguno se sacó.

- `fueraDeTramo.test.ts` (a1): exigía aceptar 60 a 70 desde el 2026-01-01 cruzando un corrimiento del 2026-03-01. Es justo lo que ahora se rechaza: exige aceptar 60 a 70 hasta ese día y 70 a 80 desde ahí.
- `pedidosConNumeracionVieja.test.ts` (responsable desde la víspera): exigía aceptarla sin fin; ahora termina el día de la inversión. Sigue exigiendo el 409 con los km de hoy y el 201 con los de la víspera.
- `situacion.test.ts`: exigía la causa y el fundamento en claro en el evento; ahora exige «[reservado]». Lo que devuelve la lectura se exige igual.
- `cargaInicial.test.ts`: la lista de rutas que escriben suma las seis nuevas.

### Qué queda sin cumplir o sin probar

- **El eje después de correr un tramo.** Los puntos fijos de los extremos del eje anterior siguen vigentes y ninguna ruta les da la baja (T1-13). Si los km se corren (0 a 10 pasa a 5 a 15), el eje nuevo del ramal queda `sin-calibrar` y el tramo sale sin geometría. Si el tramo se invierte en el lugar, el eje nuevo queda bien. Pasaba igual por la carga inicial. Hace falta una tarea aparte: que el eje nuevo le dé la baja a los puntos de los extremos del anterior.
- Las asignaciones que ya cruzaban un corrimiento al integrar esto no se revisan ni se listan.
- Una acción legal cargada por error no se puede anular: saca al paso de los expuestos y no hay ruta que lo deshaga. El criterio pide que no se borre y no pide otra cosa.
- Los eventos publicados antes conservan los textos que llevaban.
- Una asignación mal cargada que se descubre después del acta solo se puede terminar: así lo pide el criterio.

### Verificación

Node 24, con PostgreSQL y MinIO, después del último cambio de código:

- Lint, tipos del módulo y de `apps/api` y `apps/worker`, límites y trazabilidad, en verde.
- `modulos/red-ferroviaria`, `apps/api` y `apps/worker` completos, en verde. `pnpm verificar` entero queda para el CI.
- El primer CI de la PR (529ddb63) falló; la causa que se encontró es la cobertura por archivo: `responsableTrasCorrer.ts` tenía 73,68 % de ramas contra un mínimo de 75. Se sumó `responsableTrasCorrer.test.ts`, con los casos que faltaban: la vía que después sale de la concesión y la que no se puede llevar a los km nuevos. Con la cobertura medida, el módulo pasa: 142 archivos y 1621 tests.
- **En rojo antes:** sin la regla nueva, los tests del corrimiento fallan por las dos rutas con 201 en lugar de 422. Las demás rutas no existían. Se sacó cada control por separado y falló al menos un test: anuladas en las lecturas, alargar un fin, la `numeracion` del eje, el acta pendiente y la acción legal repetida.
- La carrera entre dos pedidos se prueba con el candado de la línea tomado y esperando a que los dos lo pidan, sin tiempos fijos.
- El cambio no lo leyó todavía un revisor independiente.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** El concesionario puede, también después del Acta de Toma de Posesión, cambiar la situación de un tramo, asignar un responsable de mantenimiento o de circulación, terminar la asignación antes de lo previsto, cambiar el eje de un ramal y registrar una acción legal por un paso a nivel no autorizado. Antes del acta puede además anular una asignación cargada por error, que deja de contar a toda fecha. Una asignación que empieza antes de un cambio de km y sigue después se rechaza si pasaría a cubrir otra vía, y el sistema dice en qué asignaciones cargarla.
- **Por qué es sensible:** El responsable de un tramo decide qué ve un subcontratista (contrato 7.2.10.2 y 21.1). La acción legal saca al paso de la lista de expuestos a la multa (anexo IV 5.3.3). El acta congela la red de ese día, y con ella la defensa del concesionario (contrato 5.4.2 y 9.6.7).
- **Qué mirar:** ¿Está bien que una sola persona del concesionario registre estos cambios, sin que otra los confirme? ¿Tiene que poder deshacerse una acción legal cargada por error? Hoy no se puede.
- **Si está mal:** Un subcontratista podría ver ramales que no le tocan o dejar de ver los suyos, o un paso podría figurar con acción legal sin tenerla. Los cambios quedan con su autor y su motivo o constancia, y no tocan lo congelado. Una asignación equivocada se termina o, antes del acta, se anula; una acción legal equivocada solo se arregla con un cambio en el sistema.
