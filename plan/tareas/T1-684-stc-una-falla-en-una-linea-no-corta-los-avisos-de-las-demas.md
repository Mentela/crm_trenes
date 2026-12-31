---
id: T1-684
titulo: STC: una falla en una línea no corta los avisos de las demás
etapa: 1
modulo: modulos/stc
estado: hecha
depende: [T1-667]
requisitos: []
requiere_humano: true
---

## Objetivo

Los avisos diarios se recorren línea por línea. Si una falla siempre, por ejemplo por un dato que la base rechaza, las que siguen no avisan, ni ese día ni los siguientes.

## Criterio de aceptación

- Cada línea corre aparte: si una falla, las demás avisan (test de la tarea entera, con una línea que la base rechaza de verdad).
- Vale para los tres recorridos: `avisarVencimientosDeLicencias` (`src/aplicacion/avisos.ts`) y los dos de `avisarLineasQueNoPuedenOperar` (`avisosDeLinea.ts`).
- Si falla la primera de las dos funciones, la segunda corre igual (`src/worker.ts`, con test).
- Al terminar se lanza lo que falló, para que el trabajo se reintente y quede en el log. El log dice qué línea fue, sin el mensaje de la base.
- El reintento no repite lo que ya salió (test).
- **Qué día es cada fecha.** En los avisos de línea, `avisadoEl` dice ser la fecha en que se emitió, pero en un reintento de otro día es la del día en que tenía que salir; en los de 90 y 30 días es la hora real. Las descripciones dicen qué es cada una, o salen las dos. El contrato dice a qué día corresponde `restanteDias`.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-004
- `modulos/stc/src/aplicacion/avisos.ts`, `avisosDeLinea.ts` y `src/worker.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Propuesta al hacer T1-667 (PR #676), 2026-12-31. Sale de leer el código: primero se reproduce.
- Ajustada el 2026-12-31 por [T2-116](T2-116-plan-seguimientos-de-las-pr-662-671-y-676.md): suma el criterio de las fechas (revisión de la PR #676).

### Cómo quedó (2026-12-31)

- **Reproducido antes**, con PostgreSQL real, `crm_app` y una restricción que rechaza una línea de verdad (23514): no salía el aviso de ninguna de las que seguían, en los tres recorridos. Si fallaba la primera función, la segunda no corría.
- **Cada línea corre aparte** (`src/aplicacion/fallasDeAvisos.ts`), con el cálculo incluido, y cada aviso sigue en su transacción. Las dos funciones de la tarea también corren aparte.
- **Al terminar se lanza lo que falló**, y el trabajo se reintenta como fijó T1-667. El error (`AvisosSinSalir`) dice qué aviso, qué línea y el código (`licencia-vencida de belgrano (concesionaria): DatabaseError 23514`), sin el mensaje ni el error original.
- **El log del worker** lleva una línea por falla: `tarea`, `trabajoId`, `aviso`, `empresaId`, `linea` y `falla`, el resumen del núcleo (`resumenDelError`), que no copia el mensaje ni el `detail`. pg-boss guarda solo la clase, como antes.
- **Si todas las fallas son la auditoría ocupada, se lanza ese mismo error.** El trabajo sigue quedando con `auditoria-ocupada`. Ahora cada línea espera su tope de 2 segundos, en vez de cortar en la primera.
- **El reintento, también después de la medianoche,** sigue recibiendo la hora del día en que tenía que salir (T1-667): emite lo que faltó con esa fecha y no repite lo que salió. Lo cubren el test de cada recorrido y los de `apps/worker/src/avisosConLaAuditoriaOcupada.test.ts`, sin cambios.
- **Las fechas: se describe cada una**, sin publicar un dato nuevo ni cambiar el significado de ninguno. Está en `SPEC.md` («Qué día es cada fecha»), en el OpenAPI de `avisadoEl` y en `src/contratos.ts` para `restanteDias`. Ningún módulo consume hoy estos tres eventos.
- **Si no se pueden leer los sistemas**, no hay línea que nombrar: el error y el log dicen de qué avisos se trata y que fue en todas.
- **Queda igual:** una línea que falla siempre agota los reintentos todos los días y se ve solo en el log. Avisarle a una persona es de T1-689 y T1-690. Si a una línea le tocan a la vez los avisos de 30 y de 7 días antes de la toma de posesión y falla el primero, el otro espera al reintento.
- **Ningún assert existente cambió.** Sin quien reciba las fallas, las dos funciones lanzan al final la primera tal como vino, que es lo que ya exigía `avisos.test.ts`; la tarea siempre las recibe.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** media
- **Qué cambió:** Los avisos diarios del STC (licencia o contrato por vencer o vencido, línea sin sistema) salen línea por línea. Antes, si una línea fallaba, las que seguían no avisaban, ni ese día ni los siguientes. Ahora avisan todas las demás, y la que falló se vuelve a intentar sin repetir lo que ya salió. El log dice qué línea falló, sin copiar los datos de la licencia. Además quedó escrito qué día es cada fecha de un aviso que sale después de la medianoche.
- **Por qué es sensible:** Esos avisos anticipan obligaciones ante el Concedente: tener las licencias vigentes (contrato 7.7.2) y el sistema de cada línea para la toma de posesión (contrato 5.2.1 inc. 7; anexo IV 5.5).
- **Qué mirar:** Una línea que falla siempre no avisa, y por ahora eso se ve solo en el log del worker (T1-689 y T1-690 avisan a una persona). La fecha «avisado el» es el día en que el aviso tenía que salir en los de licencia vencida y línea sin sistema, y el día en que salió en los de 90 y 30 días. ¿Alcanza con que esté explicado, o conviene mostrar las dos?
- **Si está mal:** Un aviso podría no salir o salir dos veces. No cambia ningún plazo, ni qué línea puede operar, ni lo que ya se avisó.
