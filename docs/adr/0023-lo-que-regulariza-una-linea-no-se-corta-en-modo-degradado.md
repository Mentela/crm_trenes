# 0023. Lo que sirve para regularizar una línea no se corta en modo degradado

Estado: Propuesta · Fecha: 2026-12-24 · Decide: Lorenzo · Enmienda: [ADR 0019](0019-modo-degradado-del-stc-en-el-arranque.md), punto 1 de «Decisión» · Origen: revisión de la PR #421 (T1-388) · Aplica: [T1-397](../../plan/tareas/T1-397-api-la-decision-y-los-avisos-de-trafico-siguen-disponibles-en-modo-degradado.md)

## Contexto

Con el ADR 0019, si una línea no tiene habilitado el STC, la API arranca igual y responde 503 `stc-no-habilitado` en las rutas de operación de esa línea. El corte es por prefijo: todo `/stc` y todo `/trafico`, salvo `/stc/sistemas-conectados`.

Hoy `/trafico` no tiene ninguna ruta que opere trenes. Tiene dos cosas:

- **La decisión del sistema de tráfico** (`/trafico/decisiones-de-sistema`): elegir entre el STC de BCyL y uno alternativo, y registrar que se le comunicó a la AC (contrato 5.2.1 inc. 7 y 5.2.2 inc. 2).
- **Los avisos de que falta esa comunicación** (`/trafico/avisos-de-comunicacion`, T1-388).

O sea que el corte alcanza justo a quien necesita regularizarse:

1. Desde la TdP, una línea sin sistema conectado no puede registrar su decisión ni la constancia de haberla comunicado, mientras corre la multa por atraso (anexo IV 5.5).
2. Con el simulador configurado, que es lo normal para probar y capacitar, pasa lo mismo **antes** de la TdP, cuando todavía se está en plazo. El ADR 0019 ya lo dejó anotado «a confirmar por Lorenzo», punto (a).
3. La línea con avisos vencidos es la que no los puede leer. Además, el listado sin `?linea=` responde 503 para todas las líneas mientras una esté degradada.

El ADR 0019 pide revisarlo «si aparece una ruta de configuración de tráfico que tenga que seguir disponible en modo degradado». Es este caso.

## Opciones consideradas

| Opción | A favor | En contra |
| --- | --- | --- |
| A. Dejar el corte como está | No cambia un control del STC | La línea en falta no puede registrar lo que la regulariza ni ver sus avisos |
| B. Dejar afuera del corte solo los avisos | Cambio mínimo; se ven los vencimientos | La decisión y la comunicación siguen bloqueadas |
| C. **Dejar afuera los avisos y las rutas de la decisión, con una lista cerrada** | La línea se puede regularizar desde la API, con su auditoría; lo que se sume a `/trafico` para operar se corta solo | Hoy no queda ninguna ruta de tráfico cortada: el corte protege lo que venga en la etapa 2 |
| D. Sacar `/trafico` del corte | Simple | Las rutas de operación de la etapa 2 quedarían abiertas sin que nadie lo decida |

## Decisión

Propuesta: **C**.

1. No se cortan, aunque la línea esté degradada: `/trafico/decisiones-de-sistema` completa (lecturas, alta, corrección y comunicación) y la lectura de `/trafico/avisos-de-comunicacion`. Se suman a `/stc/sistemas-conectados`, que ya estaba afuera.
2. Es una lista cerrada en `apps/api/src/modoDegradado.ts`. Toda ruta nueva bajo `/stc` o `/trafico` se corta, salvo que otro ADR la sume. Un test exige que cada ruta esté clasificada.
3. No cambia quién puede hacer qué: decidir, comunicar y leer los avisos sigue siendo solo del concesionario, con el mismo alcance y la misma auditoría.
4. No habilita a operar: la línea sigue degradada hasta tener un sistema real con su licencia o contrato vigente (contrato 7.7.2).

## Consecuencias

- Registrar la decisión no levanta el modo degradado. Eso lo hace cargar el sistema conectado.
- Si se acepta, T1-397 pasa a `lista`, y la línea «Estado» del ADR 0019 suma que este lo enmienda.
- Si se rechaza, T1-390 tiene que mostrar que los avisos de tráfico de una línea degradada no se pueden leer, y el concesionario registra la decisión recién después de regularizar el STC.
