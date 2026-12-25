---
id: T1-517
titulo: Red ferroviaria: prioridad alta: después de correr un tramo, los km se comparan en una misma numeración
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-507]
requisitos: [REQ-RED-003, REQ-RED-008, REQ-RED-009, REQ-RED-010, REQ-RED-011]
requiere_humano: true
---

## Objetivo

Desde [T1-507](T1-507-red-ferroviaria-prioridad-alta-correr-un-tramo-lleva-sus-capas-de-via.md), correr un tramo lleva sus capas de vía a los km nuevos, y cada segmento queda con versiones en dos numeraciones: la de antes y la de después. Las demás operaciones comparan los números tal como están guardados, sin pasarlos de una a la otra. Así pueden dejar, en los días anteriores al corrimiento, la clase de otra vía; si después se registra un acta con una de esas fechas, la congela. **Tiene que estar antes de la primera toma de posesión.**

La sesión de revisión lo reprodujo por las rutas:

| Qué se hace después de correr | Qué pasa hoy |
| --- | --- |
| Partir el segmento y cargar la recibida de una parte | Los días anteriores quedan con la clase de otra vía. Un acta con fecha anterior al corrimiento la congela |
| Corregir el inicio de un segmento que empezaba después, para que empiece antes | Los días viejos reciben los km nuevos, o responde 422 |
| Cargar una capa con vigencia anterior al corrimiento | Queda en los km viejos también después |
| Cargar una velocidad mayor donde hubo una menor, recortada como mal cargada | Entra sin el acto del anexo IV 5.2 |
| Corregir como `mal-cargado` un extremo | No llega a la otra numeración o, si el número coincide, la cambia mal |
| Cargar en km que antes eran de otro tramo, o corregir un inicio hacia adelante | Pide un acto que no corresponde |

## Criterio de aceptación

- Partir, corregir los km o el inicio, cargar e importar capas, y los controles de autorización llevan los km a una misma numeración, según las versiones del tramo, antes de comparar o de copiar.
- Un test por ruta por cada fila de la tabla, atendido con `crm_app` y visto en rojo antes.
- Un test al azar: correr y después partir o corregir da lo mismo, todos los días, que partir o corregir y después correr.
- Después de cada caso no queda ningún segmento sobre km sin tramo, ni dos encimados en la misma capa y vía.
- Lo congelado por un acta no cambia.
- `SPEC.md` y el OpenAPI al día: se quita la tabla de límites que dejó T1-507. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; anexo IV 5 y 5.2; técnico 24.1.3; REQ-RED-003 y REQ-RED-008 a REQ-RED-011.

## Notas

- **Sensible, prioridad alta:** decide qué clase de vía queda en cada km los días anteriores a un corrimiento.
- Si no entra en una PR, se frena y se propone cómo partirla: primero partir, corregir el inicio y cargar.
- Mientras no esté, rige la instrucción de operación del [handoff](../handoff-cierre.md), sección c.
- Pedida por la sesión de revisión en la PR #530, 2026-12-25.
