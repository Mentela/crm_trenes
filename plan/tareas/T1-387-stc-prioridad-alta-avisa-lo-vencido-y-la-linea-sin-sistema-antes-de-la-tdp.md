---
id: T1-387
titulo: STC: prioridad alta: avisa la licencia vencida y la línea sin sistema conectado antes de la TdP
etapa: 1
modulo: modulos/stc
estado: hecha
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
- **Plan:** regla pura en `src/dominio/avisosDeLinea.ts`; tabla nueva `stc.avisos_de_linea` (migración `0005`); caso de uso `avisarLineasQueNoPuedenOperar`; `crearTareasDeStc` en `@crm/stc/worker`; ruta `GET /stc/sistemas-conectados/avisos`.
- **Hecho:** todos los criterios. Dos eventos nuevos, `stc.licencia-vencida` y `stc.linea-sin-sistema`.
- **Para T1-389:** `crearTareasDeStc({ empresa, lineas, tomaDePosesion })`, con la TdP como fecha civil argentina `AAAA-MM-DD`; admite también `firmaDelContrato`. Reemplaza a `tareas`: mismo nombre y horario, se registra una sola de las dos. **Hasta esa tarea, el worker sigue sin emitir los avisos nuevos.**
- **Para T1-390:** la ruta es `/stc/sistemas-conectados/avisos` y no `/stc/avisos`, porque las rutas de operación de `/stc` responden 503 en la línea degradada (ADR 0019), que es la que tiene avisos. Una línea vencida suma un aviso por día hábil: la pantalla puede agrupar por línea.
- **Interpretaciones:** antes de la TdP se mira qué sistema va a regir ese día, así que uno real ya cargado con esa fecha resuelve la línea. Los 30 y 7 días se cuentan, como en tráfico, hasta el último día antes de la TdP: con TdP el 1 de marzo de 2027, el primero sale el 29 de enero. Una línea vista por primera vez a 7 días o menos recibe los dos umbrales juntos, también como en tráfico.
- **Conservación:** el aviso de una línea sin ningún sistema queda con `conservar_hasta` nulo, porque la fecha sale del sistema cargado. La base no deja borrar ningún aviso.
- **Sin cumplir o sin cubrir:** una línea cuyo único instrumento todavía no empezó (`instrumento-no-vigente`) responde 503 desde la TdP y no avisa: el criterio no la nombra. Los puentes y asuetos de cada año no están cargados en el calendario: esos días avisa igual.
- **Asserts cambiados en tests existentes:** `licencia.test.ts` (la licencia vencida ahora exige el aviso), `plugin.test.ts` (la lista de rutas suma la nueva) y `migraciones.test.ts` (la lista de tablas con índice por empresa y línea suma `avisos_de_linea`). En `licencia.test.ts` y `arranque.test.ts` cambiaron además tres títulos, sin tocar sus asserts.
- **TdP postergada:** los avisos emitidos con la TdP anterior quedan resueltos si la lectura conoce la vigente (`tomaDePosesion` en las dependencias del módulo). **`apps/api` todavía no se la pasa:** hasta que lo haga, un aviso de la TdP anterior puede figurar vencido. Va en una tarea de `apps/api`, antes de T1-390.
- Un cursor mal formado responde 400 `cursor-invalido`, como se unifica en T1-394.
- **Revisión:** la hicieron dos revisores en contexto limpio (código y seguridad), sin hallazgos críticos ni altos. Encontraron lo de la TdP postergada. Los tests se escribieron junto con el código, no antes.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** el módulo de STC puede avisar una vez por día hábil la licencia o el contrato vencido, y avisar la línea que llega a la TdP con el simulador o sin sistema: 30 y 7 días antes, y cada día hábil desde la TdP. El concesionario puede consultar los avisos de su empresa por una ruta nueva. El worker todavía no emite los avisos nuevos: lo conecta T1-389.
  En `modulos/stc/src/dominio/licencia.test.ts` el test de la licencia vencida exigía que no hubiera ningún aviso; ahora exige el aviso diario, y sigue exigiendo que no salga el de 90 o 30 días.
  En `modulos/stc/src/http/plugin.test.ts` se exigían exactamente seis rutas; ahora, las mismas seis más la de avisos. En `modulos/stc/src/db/migraciones.test.ts` se exigían tres tablas con índice por empresa y línea; ahora, las mismas tres más la de avisos de línea.
- **Por qué es sensible:** operar sin licencia vigente o llegar a la TdP sin el sistema definido tiene consecuencias contractuales (contrato 5.2.1 inc. 7 y 7.7.2; anexo IV 5.5: 1.000 UP por día de atraso).
- **Qué mirar:** ¿está bien que una línea deje de avisar antes de la TdP apenas se carga un sistema real que rige desde ese día? ¿Hace falta que también avise una línea cuya licencia está cargada pero todavía no empezó? Hoy esa línea no avisa.
- **Si está mal:** una línea puede llegar a la TdP, o seguir operando, sin que el sistema lo avise. Se corrige la regla con otra tarea; los avisos ya emitidos no se borran ni se modifican.
