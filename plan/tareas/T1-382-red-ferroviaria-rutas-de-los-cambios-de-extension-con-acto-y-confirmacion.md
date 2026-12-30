---
id: T1-382
titulo: Red ferroviaria: rutas de los cambios de extensión, con el acto del Concedente y la confirmación de otro usuario
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-379, T1-621]
requisitos: [REQ-RED-032]
requiere_humano: true
---

## Objetivo

El concesionario no decide solo qué forma parte de la concesión: cada alta o baja de tramos, ramales, estaciones o pasos a nivel depende de un acto del Concedente. Los casos de uso de T1-70 (`pedirDesafectacion`, `responderPedidoDeDesafectacion`, `desafectarTramo` y `afectarTramo`) existen, pero no tienen rutas ni piden que confirme otra persona.

## Criterio de aceptación

- Rutas para pedir una desafectación, registrar la respuesta y registrar una afectación o desafectación. Escribe solo el rol `concesionario`, con su alcance; la AC, la CNRT y los demás roles solo leen (403).
- **Todo cambio de extensión lleva la referencia al acto:** tipo, número, fecha y documento adjunto. Sin acto, 422. Rige desde la fecha del acto.
- **Separación de funciones:** quien carga el cambio no lo confirma (403); lo confirma otro usuario del concesionario con alcance sobre la línea. Sin confirmar, no cambia el alcance ni los totales, y se ve como pendiente.
- Nunca se borra: los cambios van por vigencia y la historia se consulta a una fecha.
- Antes de la ruta que desafecta: cuando solo un pedazo sale de la concesión, `responsable-cambia-de-via` deja de cortar la parte entera sin avisar. Con 0 a 10 invertido el 1 de marzo y 20 a 30 desafectado el 1 de mayo, pedir 5 a 25 propone 10 a 25 hasta el 1 de mayo y no dice que desde ahí 10 a 20 queda sin asignar. Propone lo que queda o dice qué km salen y cuándo, con test.
- Auditoría y outbox en la misma transacción, también al confirmar. OpenAPI y `SPEC.md` al día.
- Tests `REQ-RED-032` atendidos con `crm_app`: sin acto, 422; quien carga no confirma, 403; dos confirmaciones a la vez, una sola; lectura a una fecha anterior al cambio; intento de borrado, rechazado; rol de solo lectura, 403.
- Ningún test existente se afloja. `pnpm verificar` en verde.

## Fuentes

- Contrato 6.2.1 (afectación), 6.3.1 a 6.3.4 (pedido y respuesta en 30 días, con ADIF o AABE), 6.3.5 a 6.3.7 (Ley 19.076) y 7.4.1 (Obras Adicionales que habilitan tramos); [plan/decisiones.md](../decisiones.md), 2026-12-22, «Quién carga y quién cambia la red».

## Notas

- **Sensible:** cambia el alcance de la concesión.
- Desafectar un tramo también puede dejar responsables, estaciones, pasos y obras fuera de la red, y no pasa por el control de [T1-434](T1-434-red-ferroviaria-prioridad-alta-correr-un-tramo-no-deja-colgado-lo-que-tiene-encima.md), que mira solo al correrlo. Esta tarea lo tiene que resolver. Lo pidió la sesión de revisión en la PR #520, 2026-12-25.
- La situación, los responsables, el eje y las acciones legales no cambian la extensión: van en [T1-422](T1-422-red-ferroviaria-rutas-de-la-situacion-los-responsables-el-eje-y-las-acciones-legales.md).
