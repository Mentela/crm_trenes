---
id: T1-388
titulo: Tráfico: prioridad alta: avisa el plazo vencido y toda línea de la concesión, tenga o no decisión
etapa: 1
modulo: modulos/trafico
estado: lista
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
