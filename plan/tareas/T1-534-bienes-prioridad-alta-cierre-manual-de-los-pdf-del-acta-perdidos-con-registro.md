---
id: T1-534
titulo: Bienes: prioridad alta: cierre manual de los PDF del acta perdidos, con registro
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-423]
requisitos: [REQ-BIE-005, REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Un PDF del acta o de una comunicación que quedó `pendiente` y falta en el almacén no tiene salida si también se perdió el asentado que sirve de control: la conciliación falla cada hora. T1-423 lo resolvió para las fotos; para los PDF no hay cierre manual. **Es condición de la primera toma de posesión** (contrato 5.4.2).

## Criterio de aceptación

- Una intención de PDF del acta o de una comunicación que sigue `pendiente` se cierra a mano: la pide una persona, con motivo, y la confirma otra. Quien pidió recibe 403, y también lo impide la base.
- El almacén se comprueba como en T1-423, con los PDF asentados: el más cercano o, si se perdió, el siguiente sano de cada lado. El más reciente no se saltea. Con el almacén equivocado no se cierra nada, con test contra dos buckets.
- El pedido dice qué asentado se salteó, sin datos de otra empresa, y al confirmar no se saltea ninguno que el pedido no diga. El asentado que se perdió queda registrado para que alguien lo investigue, sin cambiar de estado.
- La nota decide, con su fundamento, qué pasa con un PDF que está en el almacén pero es huérfano y tiene el control perdido: hoy tampoco sale de `pendiente`. Tiene que poder salir.
- Al cerrar la pendiente, la conciliación siguiente termina bien si no queda otra trabada.
- El motivo y todo texto que pueda nombrar a una persona van a la tabla reservada, no a la auditoría ni a los eventos (T1-499).
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2; REQ-BIE-005 y REQ-BIE-006.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 9 (Evidencias que no se pueden borrar).
- Es la segunda parte de T1-423, que ya preveía partirse en fotos y PDF (PR #546, 2026-12-28).
