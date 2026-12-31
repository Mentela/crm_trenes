---
id: T1-688
titulo: Worker: los avisos del día salen aunque el worker estuviera apagado a esa hora
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-667]
requisitos: []
requiere_humano: true
---

## Objetivo

Los avisos diarios se encolan a una hora fija, a la madrugada. Si el worker está apagado en ese momento, por ejemplo por una actualización, pg-boss no encola lo que se perdió. Los de ese día no salen y no queda nada en el log.

## Criterio de aceptación

- Si el worker arranca después de la hora de una tarea de una vez por día y la de hoy no corrió, corre al arrancar (test con pg-boss real).
- El aviso sale con la fecha del día en que tenía que salir. Si estuvo apagado varios días, la nota dice qué pasa con los anteriores, tarea por tarea.
- Dos workers que arrancan a la vez la corren una sola vez, y no se repite un aviso que ya salió (tests).
- El log dice que se recuperó una corrida perdida.
- **Un trabajo que quedó a medias y corre otro día** avisa hoy solo con la fecha vieja. Además de lo que corresponde al día perdido, sale lo de hoy, y no se avisa algo que hoy ya está resuelto. Un test por caso: el trabajo del domingo que corre el lunes avisa también la licencia que venció el lunes; una licencia ya renovada no se avisa como vencida; el aviso de un umbral, que se guarda una sola vez, dice los días que faltan de verdad.
- El reintento que solo cruza la medianoche sigue como lo dejó la PR #676.
- Un test falla si se saca el `Math.max(0, …)` de `atrasoMs`, que cubre el reloj de la base adelantado.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-004
- `apps/worker/src/tareas.ts`; la opción `missed` de pg-boss 12.38.1

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Con `missed`, la fecha del trabajo sería la de la recuperación y no la del día perdido: no alcanza con cambiar la opción.
- Encontrado por una lectura independiente de la PR #676, 2026-12-31. Sale de leer el código: primero se reproduce.
- Ajustada el 2026-12-31 por [T2-116](T2-116-plan-seguimientos-de-las-pr-662-671-y-676.md): suma el trabajo que corre otro día y el test de `atrasoMs` (revisión de la PR #676).

### Cómo quedó (2026-12-31)

- **Reproducido antes**, con pg-boss 12.38.1 real: con el cron guardado y el worker apagado a su hora, el que arranca después no encola nada, ni en una tarea de prueba ni en STC y tráfico. También se reprodujo el trabajo que corre otro día: avisaba solo con la fecha vieja, y el umbral decía los días de antes.
- **Al arrancar se busca la última corrida perdida** (`apps/worker/src/recuperacion.ts`): si desde la última hora en que tenía que salir no hay ningún trabajo de esa tarea, se encola uno que lleva esa hora. Vale para las cinco tareas de una vez por día, con los mismos reintentos de T1-667.
- **Qué corrió lo dice la base**, en `pgboss.job`. pg-boss guarda un trabajo 7 días después de terminado y 14 si nadie lo tomó. Acá se mira a lo sumo un día para atrás, así que alcanza.
- **Dos workers a la vez encolan uno solo:** el id del trabajo sale de la tarea y de la hora, y es clave primaria. Si además hubiera otra corrida del mismo día, cada módulo guarda sus avisos con una clave única y no los repite.
- **No frena ni tumba el arranque:** corre después de «worker iniciado», sin que nadie la espere. Si no se puede mirar o encolar, queda en el log y se vuelve a intentar al minuto.
- **Si arranca justo a la hora,** el cron todavía puede encolar la suya. La recuperada espera hasta dos minutos después de la hora, vuelve a mirar y, si ya está, termina sin correr.
- **El log** dice «la tarea no salió a su hora: se encola la corrida perdida» y, al terminar, «se recuperó una corrida perdida», con la tarea y la hora en que tenía que salir.
- **No se recupera:** la corrida de una tarea que se registra por primera vez, porque no perdió nada; la que falló y agotó sus intentos, que sigue como la dejó T1-667 (avisa T1-690); y la que se perdió con el worker prendido y la base caída, hasta que un worker arranque.

**El trabajo que corre otro día** (en STC y tráfico): primero avisa lo de hoy y después lo del día perdido. Los umbrales se guardan una sola vez, así que salen con los días que faltan de verdad. Se considera otro día si cambió la fecha argentina y el atraso es mayor que lo que pueden durar los reintentos (3 horas y cuarto). Un reintento que solo cruza la medianoche sigue como en la PR #676.

Si estuvo apagado varios días, se recupera solo la última corrida. Los días anteriores, tarea por tarea:

| Tarea | Qué pasa con los días anteriores |
| --- | --- |
| `stc.avisos-de-licencia` | Lo vencido no se avisa por cada día hábil perdido: si sigue vencido, lo dice la corrida recuperada, con los días que pasaron. Un umbral de esos días sale igual, con los días que faltan de verdad. Lo que venció y se resolvió en el medio no se avisa |
| `trafico.avisos-de-comunicacion` | Lo mismo |
| `sucesos.relojes-del-plan-de-respuesta` y `sucesos.remision-del-registro-semestral` | Nada se pierde: no avisan por día, y la corrida recuperada avisa todo lo que está por vencer o vencido, con la hora en que corre |
| `exportacion.vencer-pedidos` | Nada se pierde: vence todos los pedidos que ya pasaron su fecha |

**Los tests:** `corridasPerdidas.test.ts` (pg-boss real) y `recuperacion.test.ts` (la cola que falla o no contesta). Once de los primeros estaban en rojo antes. El de `atrasoMs` falla si se saca el `Math.max(0, …)`. **Ningún assert existente cambió.**

### Falta: un caso de «no se avisa algo que hoy ya está resuelto» (STC)

**Este criterio no se cumple entero, y no se puede desde `apps/worker`.** Se cumple si la renovación rige desde el vencimiento, aunque se cargue después (test), y siempre en tráfico, que mira si la comunicación está vigente hoy (test). **No se cumple si la licencia estuvo un tiempo vencida y se renovó antes de que corriera el trabajo atrasado:** el trabajo del viernes que corre el lunes avisa que el viernes estaba vencida, aunque rija una nueva desde el lunes. Se comprobó con pg-boss real. El aviso lleva la fecha del viernes, que es cierta, pero ya no hay nada que hacer.

Se propone una tarea para `modulos/stc`: que la tarea diaria reciba, además de la hora, el día perdido, y que para ese día avise solo lo que sigue sin resolver. También ahí, y en `modulos/trafico`: un umbral que nunca se avisó y que hoy ya no corresponde, porque el plazo venció en el medio, sale con los días de aquella fecha. Después, `apps/worker` les pasa ese dato (`conLaFechaEnQueTeniaQueSalir`, en `registro.ts`) y suma el test que falta.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** media
- **Qué cambió:** Si el sistema estaba apagado a la madrugada, a la hora de los avisos diarios (licencia o contrato del STC, línea sin sistema, comunicación del sistema de tráfico, plan de respuesta y registro semestral), ahora salen cuando vuelve a prender, con la fecha del día en que tenían que salir. Antes ese día no salía ninguno y no quedaba nada escrito. Si un aviso atrasado sale recién otro día, sale también lo de hoy, y los días que faltan son los de verdad.
- **Por qué es sensible:** Esos avisos anticipan plazos ante el Concedente y la CNRT: el sistema de tráfico de cada línea (contrato 5.2.1 inc. 7) y las licencias vigentes (contrato 7.7.2; anexo IV 5.5).
- **Qué mirar:** Si estuvo apagado varios días, sale solo la última corrida: una licencia vencida no recibe un aviso por cada día perdido, sino uno que dice cuántos días lleva. ¿Alcanza? Además, queda un caso sin resolver: una licencia que estuvo vencida y ya se renovó puede recibir un aviso atrasado con la fecha en que todavía estaba vencida. Necesita un cambio en el módulo STC, propuesto en las notas.
- **Si está mal:** Un aviso podría no salir, salir con otra fecha o salir cuando ya no hace falta. No cambia ningún plazo, ni qué línea puede operar, ni lo que ya se avisó.
