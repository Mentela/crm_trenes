# 0022. Quién aprueba las PR a `desarrollo` y quién decide los ADR

Estado: Aceptada (Lorenzo, 2026-12-24) · Fecha: 2026-12-23 · Decide: Lorenzo · Enmienda: [ADR 0007](0007-construccion-multiagente.md), en los dos puntos de «Decisión» · Origen: [T1-373](../../plan/tareas/T1-373-plan-lo-sensible-se-integra-y-se-anota-para-la-revision-final.md), PR #407

## Contexto

El ADR 0007 fija tres cosas sobre quién aprueba:

- una PR con CI en verde y sin la etiqueta `requiere-humano` «se integra sola» («Decisión», punto 4);
- STC, boletines de vía, migraciones de datos reales y textos con efecto legal llevan esa etiqueta y esperan a una persona («Consecuencias»);
- un ADR `Propuesta` deja la tarea bloqueada «hasta que una persona decide» («Consecuencias»).

En la práctica cambió. Lorenzo aprobaba las PR sensibles sin mirarlas: frenaban el ciclo y no protegían nada. El 2026-12-22 pidió integrarlas revisadas y dejar anotado lo que una persona tiene que mirar. Los ADR `Propuesta` ya los decide la sesión de revisión por delegación desde el 2026-12-01 (`plan/decisiones.md`). Y la PR #408 dejó en `herramientas/pr.mjs` que ninguna PR se integra sin el commit aprobado.

## Opciones consideradas

| Opción | A favor | En contra |
| --- | --- | --- |
| A. Dejar el 0007 como está | No hay que cambiar nada | Contradice lo que hacen los controles y lo que pidió Lorenzo |
| B. Toda PR necesita el «apta» de la sesión de revisión; lo sensible además se anota | Una segunda mirada en todas; una persona revisa junto y por tema | Lo sensible entra a `desarrollo` antes de que lo vea una persona; el «apta» lo da otro agente |
| C. Una persona aprueba cada PR | El control más fuerte | Es lo que no funcionó: se aprobaba sin mirar |

## Decisión

Se propone la **B**. Enmienda el ADR 0007 en dos puntos:

1. **Integrar.** Ninguna PR se integra sola. Todas necesitan el «apta» de la sesión de revisión sobre el commit exacto y el CI en verde. Lo sensible, que incluye STC, boletines de vía, código de migración de datos y textos con efecto legal, no espera a una persona: se integra con su nota para la revisión final. La etiqueta `requiere-humano` queda para lo que frena.
2. **Decidir un ADR.** Los ADR `Propuesta` los decide la sesión de revisión por delegación. Los decide Lorenzo si cambian los controles, si reemplazan a otro o si son el 0002, 0006, 0007 u 0008.

El detalle (qué es sensible, qué frena, cómo se anota) está en [`docs/automatizacion.md`](../automatizacion.md). El resto del ADR 0007 sigue igual, también que `master` se mueve solo con una PR que aprueba una persona.

## Consecuencias

- Una persona tiene que revisar [`plan/revision-final.md`](../../plan/revision-final.md) antes de cada pase a `master`. Si no lo hace, lo sensible llega a producción con la sola revisión de agentes.
- Ejecutar una migración de datos reales, las credenciales, producción y los archivos de control siguen siendo de Lorenzo.
- El script no puede comprobar quién dio el «apta». El respaldo que no depende de un agente es la protección de ramas en GitHub, que todavía no está.
- Se puede volver atrás con otro ADR: lo integrado queda listado en el registro.
- Cuándo revisar: en el primer pase a `master`.
