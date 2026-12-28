---
id: T1-518
titulo: Red ferroviaria: partir un segmento con el Acta de TdP confirmada
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-517]
requisitos: [REQ-RED-003, REQ-RED-009, REQ-RED-022]
requiere_humano: true
---

## Objetivo

Con el Acta de TdP confirmada, un tramo que comparte con otro un segmento de clase, velocidad, carga por eje o superestructura no se puede correr: habría que partir el segmento, y lo congelado se compara por el id de cada uno. El sistema lo rechaza y no guarda nada ([T1-507](T1-507-red-ferroviaria-prioridad-alta-correr-un-tramo-lleva-sus-capas-de-via.md)). Además, un segmento se puede recortar después del acta con la ruta de correcciones, y el resto de la vía queda sin el dato y no se puede volver a cargar.

**Tiene que estar antes de registrar el primer acto de la autoridad de control que cambie progresivas después del acta.** No condiciona la primera toma de posesión.

## Criterio de aceptación

- Un segmento se puede partir con el acta confirmada. La comparación con lo congelado sabe de qué segmento salió cada parte: si una de las dos empeora, lo muestra (contrato 9.6.7). Lo congelado no se toca.
- Un tramo que comparte un segmento con otro se puede correr después del acta.
- Con el acta confirmada, una corrección que deja vía sin el dato responde 409 y no guarda nada.
- Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. Si un assert existente exige que partir responda 409, la nota dice qué exigía y qué exige. Los demás no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; técnico 24.1.3; REQ-RED-003, REQ-RED-009 y REQ-RED-022.

## Notas

- **Sensible, prioridad media:** cambia cómo se compara la vía con la que se recibió.
- El control del recorte puede ir primero, solo, si la tarea no entra en una PR.
- Pedida por la sesión de revisión en la PR #530, 2026-12-25.
