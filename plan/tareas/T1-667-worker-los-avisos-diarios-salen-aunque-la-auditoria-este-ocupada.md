---
id: T1-667
titulo: Worker: los avisos diarios salen aunque la auditoría esté ocupada
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-640]
requisitos: []
requiere_humano: true
---

## Objetivo

Los avisos de plazos del STC y de tráfico salen una vez por día. Si la auditoría está ocupada unos 14 segundos a esa hora, los tres intentos se agotan seguidos y ese día no sale ninguno (probado con pg-boss real en la revisión de la PR #641). Son plazos ante la CNRT y el Concedente.

## Criterio de aceptación

- **Las tareas de una vez por día reintentan con una espera que crece, hasta por lo menos una hora** (test con la cabeza de la auditoría tomada de verdad: se libera y el aviso sale).
- El reintento conserva la fecha del día en que el aviso tenía que salir, aunque caiga al día siguiente (test).
- Un reintento no repite los avisos que ya salieron (test).
- Una falla en una línea no corta las demás. Si para eso hay que cambiar un módulo, se dice en la nota y va en una tarea de cada uno.
- Un intento agotado queda en el log, como hoy.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.2.1 inc. 7 y 7.7.2; anexo IV 5.5
- `apps/worker/src/tareas.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Pedida por la sesión de revisión al leer la PR #641, 2026-12-31.

### Cómo quedó (2026-12-31)

- **Reproducido antes**, con pg-boss 12.38.1, `crm_worker` y la cabeza de la auditoría tomada por otra conexión: los tres intentos se agotan seguidos y el trabajo queda `failed` sin ningún aviso, en STC y en tráfico.
- **Seis reintentos con espera** (`REINTENTOS_DE_UNA_VEZ_POR_DIA`, `apps/worker/src/tareas.ts`): `retryLimit` 6, `retryDelay` 60, `retryBackoff` y `retryDelayMax` 1800. pg-boss espera, al azar, entre `60 × 2^(n-1)` segundos y el doble, con tope de media hora. En total, **entre 61 y 90 minutos** más lo que dure cada intento. Un intento vence a los 15 minutos (`expireInSeconds` por omisión) y sigue la misma espera; con todo, terminan más de medio día antes de la corrida siguiente.
- **Van en cada envío y en el cron guardado**, no en la cola: rigen desde el próximo arranque del worker, también en una base que ya tiene las colas.
- **La fecha.** El reintento conserva `created_on`. En cada intento, `registro.ts` arma la tarea de STC o de tráfico con la hora en que se encoló, sin tocar los módulos. Vale también si el worker se apagó con el trabajo ya encolado. **No vale si estaba apagado a la hora del cron:** pg-boss no encola lo que se perdió (`missed: skip`), y los avisos de ese día no salen. Ya pasaba antes; lo toma T1-688.
- **La cola `singleton` no se traba.** Su índice único mira solo los trabajos `active`: uno que espera su reintento no impide encolar ni correr el del día siguiente. Si coinciden, corren de a uno y cada uno avisa su día (test con dos workers).
- **Lo que ya salió no se repite.** Cada aviso se guarda, audita y publica en su transacción, con su clave única en la base.

Qué tareas la llevan, una por una:

| Tarea | Espera | Fecha del reintento |
| --- | --- | --- |
| `stc.avisos-de-licencia` (6:17) y `trafico.avisos-de-comunicacion` (6:23) | Sí | La del día en que tenía que salir: lo vencido se avisa por día hábil, y el de un viernes se perdería el sábado |
| `sucesos.relojes-del-plan-de-respuesta` (6:13) y `sucesos.remision-del-registro-semestral` (6:37) | Sí: también son avisos de una vez por día | La del momento. No avisan por día: lo que faltó sale en el intento siguiente con el estado de ese momento. La remisión, además, guarda la hora en que avisó y no puede decir otra |
| `exportacion.vencer-pedidos` (3:17) | Sí: sin eso, un pedido vencido queda `listo` un día más | La del momento: compara vencimientos |
| `sucesos.medidas-vencidas` y `sucesos.partes-diarios-sin-enviar` (dos veces por día) | No | La corrida de las 12 h recupera lo que faltó |
| Las que corren cada hora o cada 5 minutos | No | La corrida siguiente es el reintento |

Un test de `composicion.test.ts` falla si se agrega una tarea de una vez por día sin esta espera.

**Los tests** (`avisosConLaAuditoriaOcupada.test.ts`, 6, todos en rojo antes; el de la medianoche y el del día siguiente, además, con el reintento sin su fecha). La auditoría se ocupa de verdad y cada intento espera su tope entero. No se espera la hora del reintento: se comprueba la que puso pg-boss en `start_after` y después se la adelanta en su tabla. Para cruzar la medianoche avanzan lo mismo el reloj del worker y la edad del trabajo.

**Ningún assert existente cambió.** `trabajosDelPedido.test.ts` suma `atrasoMs: 0` al contexto con que llama a la tarea, porque el tipo ahora lo pide; exige lo mismo.

### Falta: que una falla en una línea no corte las demás

Con la auditoría ocupada fallan todas y las recupera el reintento. Pero si una línea falla siempre (por ejemplo, un dato que la base rechaza), las que siguen no avisan en ningún intento. No se arregla desde `apps/worker`. Va en una tarea por módulo, que carga la PR de plan T2-115 (T1-684, STC; T1-685, tráfico; T1-686, sucesos): que cada línea corra aparte, que siga con las demás si una falla y que al final lance todo lo que falló, para que el trabajo se reintente y quede en el log. Los lugares:

- **STC:** el recorrido de `avisarVencimientosDeLicencias` (`modulos/stc/src/aplicacion/avisos.ts`), los dos de `avisarLineasQueNoPuedenOperar` (`avisosDeLinea.ts`) y `manejar`, en `modulos/stc/src/worker.ts`: si falla la primera función, la segunda no corre.
- **Tráfico:** el recorrido de `avisarComunicacionesPendientes` (`modulos/trafico/src/aplicacion/avisos.ts`).
- **Sucesos** tiene la misma forma en `avisarRelojesDelPlan` (`alertas.ts`) y en `avisarPartesSinEnviar` y `avisarRemisionDelRegistro` (`alertasDeRemision.ts`).

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** media
- **Qué cambió:** Los avisos que salen una vez por día (licencia o contrato del STC, línea sin sistema, comunicación del sistema de tráfico) ya no se pierden si la auditoría está ocupada a esa hora. Antes se probaba tres veces en unos segundos y ese día no salía ninguno. Ahora se prueba siete veces, con una espera cada vez más larga, durante al menos una hora. El aviso sale con la fecha del día en que tenía que salir, aunque el reintento caiga al día siguiente, y no se repite. Tienen la misma espera los avisos diarios de sucesos (plan de respuesta y registro semestral) y el vencimiento de los pedidos de exportación, que usan la hora del momento.
- **Por qué es sensible:** Esos avisos anticipan plazos ante el Concedente y la CNRT: el sistema de tráfico de cada línea (contrato 5.2.1 inc. 7) y las licencias vigentes (contrato 7.7.2; anexo IV 5.5).
- **Qué mirar:** Si la auditoría sigue ocupada más de una hora y media, ese día no sale el aviso y queda solo en el log. Lo que tiene un umbral o sigue vencido vuelve a avisar en la corrida siguiente. ¿Alcanza con el log, o tiene que enterarse una persona? Además, si una línea falla siempre, las que siguen no avisan: lo resuelven T1-684 (STC), T1-685 (tráfico) y T1-686 (sucesos). Y si el worker está apagado a la hora en que salen los avisos, los de ese día no salen (T1-688).
- **Si está mal:** Un aviso podría no salir, salir con otra fecha o salir dos veces. No cambia ningún plazo ni lo que ya se avisó.
