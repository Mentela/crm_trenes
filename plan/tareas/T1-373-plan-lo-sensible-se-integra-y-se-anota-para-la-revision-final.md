---
id: T1-373
titulo: Plan: lo sensible se integra revisado y se anota para la revisión final, en vez de esperar a una persona
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Pedido de Lorenzo, 2026-12-22: las PR `requiere-humano` las aprobaba sin mirarlas, así que frenaban el ciclo sin proteger nada. Se cambia la aprobación una por una por un registro ordenado de lo sensible, que una persona revisa junto.

## Criterio de aceptación

- `docs/automatizacion.md` dice qué es común, qué es sensible y qué frena; cómo se revisa y se anota lo sensible; cuándo lo revisa una persona; y qué falta cambiar en archivos de control para que la regla rija.
- `plan/revision-final.md` nuevo, con el lugar para lo que se integre desde ahora y con las 155 tareas `requiere_humano` ya integradas (sin las de plan) agrupadas por tema.
- `plan/decisiones.md` («Cómo se decide») y `plan/handoff-cierre.md` apuntan a la regla y al registro.
- `node herramientas/tareas.mjs` sin errores.

## Notas

- **La revisión de prioridad alta va antes de cada PR `desarrollo → master`, no toda al final del proyecto:** la etapa 1 entra en uso en 2027 y la 5 termina en 2029 (`plan/PLAN.md`).
- **El reparto de las 155 se hizo por título,** sin releer cada PR.
- Los archivos de control (`herramientas/lib.mjs`, `herramientas/pr.mjs`, `CLAUDE.md`) no se tocan acá. T1-374 (PR #408) ya cambió los dos primeros. Hasta que cambie `CLAUDE.md`, las PR sensibles las sigue integrando Lorenzo.
- El [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) §1 da por contexto que una tarea automática no depende de una humana. Su decisión (el consumidor fija el contrato del evento) sigue igual; solo pierde ese motivo.
- **Revisión de la PR #407 (2026-12-22):** «Vigencia» dice que la regla no rige hasta que estén T1-374 (rama `tarea/T1-374`, sin integrar) y el cambio de `CLAUDE.md`, con una tabla de qué cambia en `lib.mjs`, `pr.mjs` y `CLAUDE.md`, y la lista de lo que T1-374 todavía no aplica; las mismas filas están en la sección c del handoff. Sensible suma los permisos de la base en cualquier módulo; frena suma las migraciones destructivas, sacarle la marca a otra tarea y cambiar filas existentes de `plan/revision-final.md`. STC y boletines son sensibles por ruta y, con el efecto legal y los permisos de la base, siempre de prioridad alta. El paso 3 vuelve a describir el control de hoy, con lo de T1-374 marcado. En el registro, T1-284 y T1-304 pasan al tema 1, T1-237 al 5, T1-143 al 6, y T1-215, T1-228, T1-336 y T1-342 a un tema nuevo de asserts cambiados.
- **Al traer `desarrollo` (2026-12-23), con la #408 ya integrada:** el documento pasa a la regla acordada con la sesión de revisión: todas las PR necesitan su «apta», no solo las sensibles; `pr.mjs` frena lo inequívoco y avisa el resto. «Vigencia» queda con lo que falta (`CLAUDE.md` y `construir-etapa.js`); sale la lista de lo que T1-374 no aplicaba, que ahora está en sus Notas. En el handoff, las dos tablas «Regla de lo sensible» se unen en una. En `plan/decisiones.md`, el conflicto con la #409 se resuelve con los dos textos: la regla nueva y qué vale hasta que rija.
- **Segunda revisión de la PR #407 (2026-12-23):** «Vigencia» y el handoff suman lo que falta en el ADR 0007 y en `.github/CODEOWNERS`, que solo cambia Lorenzo. Las rutas sensibles y los archivos de control quedan como los controla `lib.mjs`, y `plan/decisiones.md` remite a esa lista. `plan/tareas/README.md` no se cambia acá, porque describe la regla que todavía rige: lo actualiza la PR de plan siguiente a que rija la nueva.
- **Segunda revisión de la sesión de revisión (2026-12-23):** «Vigencia» es el único lugar que dice qué falta para que la regla rija y qué vale mientras tanto; los demás documentos apuntan ahí. El ADR 0007 decía lo contrario en dos puntos: se propone el ADR 0022, que lo enmienda y lo decide Lorenzo. El CI en rojo sale de la fila «Frena»: vuelve al implementador.

## Para la revisión final

- **Tema:** 4. Quién firma y con qué cargo
- **Prioridad:** alta
- **Qué cambió:** lo sensible deja de esperar la aprobación de una persona PR por PR. La sesión de revisión aprueba cada PR, y lo sensible queda anotado para que una persona lo mire antes de `master`. El tema es el más cercano: ninguno habla de quién aprueba en el proyecto.
- **Por qué es sensible:** define quién responde por lo que tiene efecto legal, y cuándo lo mira una persona.
- **Qué mirar:** si se está de acuerdo con las tres filas de la tabla de `docs/automatizacion.md` y con revisar lo de prioridad alta antes de cada pase a `master`.
- **Si está mal:** se cambia la fila en `docs/automatizacion.md` y en `herramientas/lib.mjs`; lo ya integrado está listado en `plan/revision-final.md`.
