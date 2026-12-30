---
id: T2-102
titulo: Tráfico: prioridad alta: la hora de la toma de posesión dice qué trenes cambian de lado y se puede volver atrás
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-05, T2-88]
requisitos: [REQ-TRA-001]
requiere_humano: true
---

## Objetivo

Si dos personas confirman por error una hora de toma de posesión demasiado temprana, los trenes que ya operaba BCyL pasan a ser del concesionario y no hay vuelta: atrasarla da 409 para siempre. Es al revés de lo que pide el contrato 5.5.2. **Va antes de la primera toma de posesión real.**

Ejemplo comprobado en la revisión de la PR #633: con la toma a las 12:00 y un tren de BCyL de 09:10 a 09:40, se acepta un cambio a las 09:00, el tren pasa a propio y volver a las 12:00 da 409. Pasa también en la primera carga, con 01:30 en lugar de 13:30.

## Criterio de aceptación

- Al pedir una hora y al confirmarla, la respuesta dice cuántos trenes y cuántos hechos cambian de lado, y de cuál a cuál. Vale también para la primera carga, y cuenta también los hechos que el 409 exime (tests por ruta).
- Si no se dice nada, el 409 sigue como hoy (test). Se puede seguir solo si quien pide lo acepta expresamente, con motivo y respaldo, y otra persona lo confirma viendo esos números (tests: sin motivo, sin respaldo y confirmado por la misma persona se rechaza).
- El ejemplo de arriba se puede deshacer, en un cambio y en la primera carga (tests).
- Si los números cambiaron entre el pedido y la confirmación, la confirmación da 409 y se pide de nuevo (test).
- La auditoría y el evento llevan los números y la aceptación (test). `SPEC.md` lo dice.
- Mismo candado por línea que las transiciones, con la carrera probada entre confirmar la hora e informar un paso.
- **Textos.** Con pasos de 14:05, 10:10, 10:20 y 10:30 y la toma a las 10:00, un cambio a las 10:20 pasa a BCyL el hecho de las 10:10, que tenía la hora bien. `SPEC.md` dice «esa hora está corrida», y el comentario del código, que los demás frenan igual: se corrigen los dos.
- Tests vistos en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.1, 5.4.2 y 5.5.2

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Pedida por la sesión de revisión, 2026-12-30, por delegación, en la revisión de la PR #633. Orden en tráfico: T2-88, esta y [T2-101](T2-101-trafico-prioridad-alta-corregir-la-hora-de-un-paso-entre-dos-personas.md).
