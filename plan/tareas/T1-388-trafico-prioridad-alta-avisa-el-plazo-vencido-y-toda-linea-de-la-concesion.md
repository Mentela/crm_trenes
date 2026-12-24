---
id: T1-388
titulo: Tráfico: prioridad alta: avisa el plazo vencido y toda línea de la concesión, tenga o no decisión
etapa: 1
modulo: modulos/trafico
estado: hecha
depende: [T1-85]
requisitos: [REQ-TRA-002]
requiere_humano: true
---

## Objetivo

El reloj de la comunicación del sistema de tráfico tiene dos huecos: pasado el día 120 o la TdP deja de avisar, y una línea a la que nadie le cargó la decisión no avisa nunca, porque la firma y la TdP salen de ese registro. Es la línea más atrasada la que queda callada. Lo encontró la sesión de revisión en la PR #413. **Va antes que cualquier otra tarea de tráfico y que las de pantallas.**

## Criterio de aceptación

- **Vencido:** pasado cada hito (el día 120 y la TdP), una línea sin comunicación vigente a la AC avisa una vez por día hábil (calendario de `@crm/plazos`) mientras siga así. Correr la tarea dos veces el mismo día no duplica, tampoco con dos corridas a la vez. Un test por hito, incluido un feriado.
- **Toda línea avisa:** cada línea de la concesión avisa aunque no tenga una decisión cargada, con la firma y la TdP de la concesión. El aviso dice si falta la decisión o solo la comunicación.
- Si las fechas de una decisión no coinciden con las de la concesión, los avisos usan las de la concesión y la diferencia queda en el log. Test.
- La función que arma las tareas del módulo recibe la firma, la TdP y las líneas de la concesión. La lista `tareas` de hoy se conserva hasta que [T1-389](T1-389-worker-prioridad-alta-pasa-los-datos-de-la-concesion-a-stc-y-trafico.md) use la nueva, para no romper `apps/worker`.
- Los avisos nuevos se guardan, se auditan y se publican en la misma transacción, como los de hoy. La migración es nueva, admite un aviso sin decisión y no toca los ya emitidos.
- Una ruta de lectura lista los avisos de la empresa: solo rol `concesionario`, paginada, con los que siguen sin resolver primero. Test por rol y por empresa.
- Un comentario dice que los 30 y 7 días son un **umbral propio**: el pliego fija el plazo, no la anticipación. Se cuentan igual que en STC ([T1-387](T1-387-stc-prioridad-alta-avisa-lo-vencido-y-la-linea-sin-sistema-antes-de-la-tdp.md)).
- `SPEC.md` y OpenAPI al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.2.1 inc. 7, 5.2.2 inc. 2 y 7.7.2; PBCG 3.2.11 (transición de hasta 120 días); anexo IV 5.5.
- REQ-TRA-002 ([plan/requisitos/TRA.md](../requisitos/TRA.md)).

## Notas

- **Sensible, prioridad alta:** tráfico.
- Si algún assert existente afirma que un hito vencido o una línea sin decisión no avisa, cambia con esta tarea y la PR lo lista.
- REQ-TRA-002 sigue `en-curso`: lo pasa a `hecho` [T1-390](T1-390-web-prioridad-alta-los-avisos-de-stc-y-trafico-le-llegan-a-una-persona.md).
- **Hecha (2026-12-24, corrida autónoma).** Plan y resultado:
  - `modulos/trafico/src/dominio/reloj.ts`: `avisosDeLoVencido` da un aviso por hito cada día hábil administrativo, desde el día 121 y desde el día de la TdP. Los umbrales de 30 y 7 días no cambian de valor ni de cuenta (días civiles hasta el último día para comunicar; para la TdP, el anterior a ella); un comentario dice que son un umbral propio.
  - `modulos/trafico/src/worker.ts`: `crearTareasDeTrafico({ firmaDelContrato, tomaDePosesion, empresa, lineas })`. Las fechas son `AAAA-MM-DD`. `tareas` se conserva, con el mismo nombre y horario.
  - `modulos/trafico/src/aplicacion/avisos.ts`: cada línea de la concesión avisa con las fechas de la concesión; `falta` dice `decision` o `comunicacion`; la diferencia de fechas queda en el log. `listarAvisos` atiende `GET /trafico/avisos-de-comunicacion`.
  - Migración `0003-avisos-de-lo-vencido-y-sin-decision.sql`: admite el aviso sin decisión y no cambia ninguna fila ya emitida. La unicidad pasa de la decisión a la línea.
  - El evento `trafico.comunicacion-del-sistema-pendiente` pasa a la versión 2 (`decisionId` y `umbralDias` pueden ser nulos y se suma `falta`). Ningún módulo lo consume todavía.
- **Interpretaciones:** con los dos hitos vencidos hay dos avisos por línea y por día hábil, uno por hito. Una línea con las fechas cargadas pero sin decisión tomada cuenta como `falta: decision`. Un aviso está resuelto si la línea tiene hoy la comunicación vigente. Las decisiones de otra empresa siguen avisando con sus propias fechas, como hasta ahora.
- **Asserts cambiados en tests que ya existían:**
  - `modulos/trafico/src/aplicacion/avisos.test.ts`: el aviso emitido se compara completo; antes no tenía `falta` y ahora exige `falta: "decision"`.
  - `modulos/trafico/src/http/plugin.test.ts`: la lista exacta de rutas exigía cinco y ahora exige las mismas cinco más la de avisos.
  - Ningún assert existente afirmaba que una línea sin decisión no avisa. El de `reloj.test.ts` «un hito vencido ya no avisa «antes»» sigue igual: habla de los umbrales anticipados.
- **Sin cumplir o a resolver fuera de `modulos/trafico`:**
  - **La ruta cae dentro del modo degradado (ADR 0019).** `apps/api/src/modoDegradado.ts` corta todo `/trafico` para una línea sin STC habilitado: si hay una línea degradada en el alcance del usuario, la lista sin `linea` responde 503, y la de esa línea también; las otras se leen con `?linea=`. Desde la TdP, la línea sin sistema es justo la que tiene avisos vencidos. Conviene decidirlo antes de T1-390 (por ejemplo, dejando la lectura de avisos siempre disponible, como `/stc/sistemas-conectados`); es de `apps/api` y del ADR.
  - Hasta T1-389 el worker usa `tareas`: ya avisa lo vencido, pero solo de las líneas con la transición cargada y con las fechas de ese registro.
  - Para T1-389: `crearTareasDeTrafico` falla al armarse si la TdP no es posterior a la firma o si hay una línea fuera de las tres del pliego. La configuración del worker hoy admite la firma y la TdP el mismo día y cualquier código en `CONCESION_LINEAS`.
  - Los feriados puente y los asuetos no están cargados en el calendario: en esos días avisa igual.
  - Las rutas de la decisión siguen mostrando los hitos con las fechas de la decisión, no con las de la concesión.
  - La migración quita la restricción `un_aviso_por_umbral`, que usa el código anterior del worker: se despliegan juntos.
- Un cursor mal formado responde 400 `cursor-invalido`, como se unifica en T1-394.
- La cuenta de 30 y 7 días es la misma que en T1-387: hasta el último día antes de la TdP, con ese día incluido.
- **Revisión:** la hicieron dos revisores en contexto limpio (código y seguridad), sin hallazgos críticos, altos ni medios. Antes, quien implementó probó quitar cinco controles (día hábil, aviso anterior, rol, empresa y orden): en cada caso falló al menos un test.
- El código se escribió antes que sus tests, no al revés como pide el flujo.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** el reloj que avisa que falta comunicarle a la AC el sistema de tráfico de una línea ahora también avisa después de vencido el plazo, una vez por día hábil y por hito, y está listo para avisar por las líneas a las que nadie les cargó la decisión. El concesionario puede leer los avisos de su empresa por una ruta nueva.
  Cambiaron dos asserts: `modulos/trafico/src/aplicacion/avisos.test.ts` exigía el aviso sin decir qué falta y ahora exige `falta: "decision"`; `modulos/trafico/src/http/plugin.test.ts` exigía exactamente cinco rutas y ahora exige esas cinco más la de avisos.
- **Por qué es sensible:** llegar a la TdP sin el sistema de tráfico decidido y comunicado tiene consecuencias contractuales (contrato 5.2.1 inc. 7, 5.2.2 inc. 2 y 7.7.2; PBCG 3.2.11; anexo IV 5.5).
- **Qué mirar:** ¿está bien que una línea con los dos plazos vencidos reciba dos avisos por día hábil, uno por el día 120 y otro por la TdP? ¿Y que, si la línea tampoco tiene habilitado el STC, la API no deje leer sus avisos hasta que se corrija?
- **Si está mal:** una línea atrasada puede quedar sin aviso, o avisar de más. Los avisos emitidos no se borran ni se modifican; se corrige el reloj y se vuelve a correr. La línea sin decisión cargada recién avisa cuando el worker use la función nueva (T1-389).
