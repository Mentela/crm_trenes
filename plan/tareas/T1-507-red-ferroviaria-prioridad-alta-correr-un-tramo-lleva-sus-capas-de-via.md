---
id: T1-507
titulo: Red ferroviaria: prioridad alta: correr un tramo lleva sus capas de vía
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-434]
requisitos: [REQ-RED-003, REQ-RED-009, REQ-RED-010, REQ-RED-011]
requiere_humano: true
---

## Objetivo

Al corregir las progresivas de un tramo, la clase de vía, la velocidad, la carga por eje y la superestructura quedan en los km viejos, sin aviso ([T1-434](T1-434-red-ferroviaria-prioridad-alta-correr-un-tramo-no-deja-colgado-lo-que-tiene-encima.md)). La clase recibida es la base del 9.6.7 y el Acta de TdP la congela por km: quedaría la de otra parte de la vía. Tampoco se las puede mover antes, porque sus km solo se corrigen dentro de los tramos que rigen. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- El tramo y sus capas se corren juntos, en la misma transacción. Se mueve el número, no la vía, con la misma cuenta que usa T1-434 para los responsables. Vale también si el tramo se invierte.
- Un segmento que cubre más de un tramo se parte, y se mueve solo la parte del que se corre.
- Vale para todos los días en que rijan los km nuevos, también para los segmentos que empiezan o cambian después. La lectura a una fecha anterior sigue dando los km viejos.
- Lo congelado en un acta no se toca, con test.
- Si algo no se puede mover, responde 409 con la lista y no guarda nada.
- La auditoría dice los km de antes y de después de cada segmento.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Técnico 24.1.3; contrato 5.4.2 y 9.6.7; REQ-RED-003, REQ-RED-009, REQ-RED-010 y REQ-RED-011.

## Notas

- **Sensible, prioridad alta:** cambia qué clase recibida congela el acta.
- Mientras no esté, rige la instrucción de operación del [handoff](../handoff-cierre.md), sección c: corregir las progresivas antes de cargar las capas.
- Pedida por la sesión de revisión en la PR #520, 2026-12-25.
