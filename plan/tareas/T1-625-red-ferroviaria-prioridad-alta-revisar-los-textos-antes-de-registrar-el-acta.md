---
id: T1-625
titulo: Red ferroviaria: prioridad alta: revisar los textos antes de registrar el acta
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-611, T1-673]
requisitos: [REQ-RED-022]
requiere_humano: true
---

## Objetivo

El acta de toma de posesión congela textos que alguien escribió a mano o que vinieron en una planilla, y pueden nombrar a una persona por error. Después de confirmarla no se pueden cambiar, y corregir con un acta pendiente obliga a descartarla. Hoy la pantalla no los muestra. **Va antes de la primera toma de posesión.**

## Criterio de aceptación

- Antes de registrar el acta, y otra vez al confirmarla, se muestran los textos que se van a congelar: la denominación de los pasos particulares, las celdas que el importador no reconoció, las observaciones, las causas, los fundamentos, la descripción de los límites, los textos de la superestructura y los estados de las obras.
- También se muestran las estaciones que no se pudieron ubicar y, al confirmar, los textos omitidos con su motivo.
- Cada texto lleva a la ruta que lo corrige. Se comprueba uno por uno que esa ruta exista; el que no la tenga se dice en la nota y se propone su tarea.
- Los campos de la superestructura, los estados de las obras y los nombres piden no escribir datos de personas, y el test del OpenAPI deja de exceptuarlos.
- Solo los ve quien puede registrar o confirmar el acta, con test de 403.
- Pasa por el flujo de pantallas del repo, con su test e2e.
- Tests por ruta, atendidos con `crm_app`, vistos en rojo antes. OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-022; contrato 6.1.4 a 6.1.6 y 9.6.7; Ley 25.326, arts. 4 y 9.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #616, 2026-12-29, por delegación.
- Ajustada el 2026-12-31 por [T2-112](T2-112-plan-seguimientos-de-las-pr-641-a-667.md): espera a [T1-673](T1-673-red-ferroviaria-el-acta-pendiente-avisa-lo-que-queda-afuera.md), que calcula lo que queda afuera del acta. La pantalla lo muestra (revisión de la PR #661).
