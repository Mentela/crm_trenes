---
id: T1-387
titulo: STC: prioridad alta: avisa la licencia vencida y la línea sin sistema conectado antes de la TdP
etapa: 1
modulo: modulos/stc
estado: lista
depende: [T1-85]
requisitos: [REQ-STC-002]
requiere_humano: true
---

## Objetivo

Hoy el reloj avisa una licencia o un contrato a 90 y 30 días de vencer y después se calla: vencido, no avisa nada. Tampoco avisa una línea que se acerca a la TdP con el simulador o sin sistema. Lo encontró la sesión de revisión en la PR #413. **Va antes que cualquier otra tarea de STC y que las de pantallas.**

## Criterio de aceptación

- **Vencido:** una línea cuyo instrumento venció, sin otro que la cubra, avisa una vez por día hábil (calendario de `@crm/plazos`) mientras siga así. Correr la tarea dos veces el mismo día no duplica, tampoco con dos corridas a la vez. Deja de avisar cuando rige una renovación o un sistema nuevo. Un test por cada caso, incluido un feriado.
- **Sin sistema:** desde 30 y desde 7 días antes de la TdP avisa cada línea de la concesión que tiene el simulador o ningún sistema conectado, un aviso por umbral. Desde la TdP, uno por día hábil mientras siga así.
- La función que arma las tareas del módulo recibe la TdP y las líneas de la concesión. La lista `tareas` de hoy se conserva hasta que [T1-389](T1-389-worker-prioridad-alta-pasa-los-datos-de-la-concesion-a-stc-y-trafico.md) use la nueva, para no romper `apps/worker`.
- Los avisos nuevos se guardan, se auditan y se publican en la misma transacción, como los de hoy. La migración es nueva y no toca los avisos ya emitidos.
- Una ruta de lectura lista los avisos de la empresa: solo rol `concesionario`, paginada, con los que siguen sin resolver primero. Test por rol y por empresa.
- Los umbrales que comparte con tráfico (30 y 7 días antes de la TdP) tienen el mismo valor y la misma forma de contar. Un comentario dice que son un **umbral propio**: el pliego fija el plazo, no la anticipación. Lo mismo para los 90 y 30 días de la licencia.
- Los textos dejan de decir que el control del arranque frena la línea; rige el ADR 0019: la API arranca y esa línea responde 503 `stc-no-habilitado`. Son el comentario de `src/dominio/licencia.ts:51` y los títulos de `licencia.test.ts:52` y `arranque.test.ts:20` y `:31`.
- `SPEC.md` y OpenAPI al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.2.1 inc. 7 y 7.7.2; anexo IV 5.5 (1.000 UP por día de atraso).
- [ADR 0019](../../docs/adr/0019-modo-degradado-del-stc-en-el-arranque.md); REQ-STC-002 ([plan/requisitos/STC.md](../requisitos/STC.md)).

## Notas

- **Sensible, prioridad alta:** STC.
- **Cambia un assert que ya existe:** `licencia.test.ts:52` afirma que una licencia vencida no avisa. Es el comportamiento que esta tarea corrige, no un test que se afloja: el assert nuevo exige el aviso. La PR lo dice en su nota.
- REQ-STC-002 sigue `en-curso`: lo pasa a `hecho` [T1-390](T1-390-web-prioridad-alta-los-avisos-de-stc-y-trafico-le-llegan-a-una-persona.md).
