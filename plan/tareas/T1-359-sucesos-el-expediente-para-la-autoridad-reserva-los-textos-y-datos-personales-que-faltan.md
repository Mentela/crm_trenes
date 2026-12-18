---
id: T1-359
titulo: Sucesos: el expediente para la autoridad reserva, salvo con incluirReservados, los textos libres y los datos personales que todavía salen completos
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-189]
requisitos: [REQ-SUC-016, REQ-SUC-017]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #389 (T1-189), 2026-12-18. T1-189 reserva en la exportación general los textos libres que faltaban y deja el resto para después. Sin `incluirReservados`, el expediente para una autoridad (`POST /sucesos/:id/exportacion`) todavía saca completos textos libres y datos personales que la exportación general ya reserva o debería reservar. Los campos, a verificar con los nombres exactos de tablas y columnas en el código al tomarla:

- `sucesos.magnitud` → ruta `detalle`, y `sucesos.no_aplica` → ruta `[].fundamento` (jsonb: se reservan por ruta, el resto del objeto sale);
- `medidas_del_suceso.descripcion` y `medidas_del_suceso.evaluacion_de_eficacia`;
- los fundamentos de las normalizaciones (la columna es `fundamento_sin_precaucion`);
- `informes_de_investigacion`: `causas` (jsonb, array de textos: ruta `causas[]`, cada elemento), `conclusiones`, `fundamento_sin_medidas` y `huella`;
- `demandas_del_suceso.copia_nombre`, `demandas_del_suceso.aviso_destinatario` y `demandas_del_suceso.constancia_referencia`;
- `comunicaciones_del_suceso.destinatario` y `constancia`;
- `versiones_de_documento.motivo`.

Son textos libres que pueden llevar nombres, documentos o datos de salud de las personas del suceso, y datos de contacto de los destinatarios (Ley 25.326, art. 2, 4 y 10: datos personales y sensibles, con el deber de confidencialidad). Los registros del suceso se conservan y se exportan con huellas verificables (técnico 8.4.1.1; contrato 7.6.5.2 y 24.3.3; REQ-SUC-016), y el expediente para una autoridad incluye los datos personales reservados solo si se registra la autoridad y el motivo del pedido, y queda auditado (técnico 8.4.2; contrato 7.6.4.2; REQ-SUC-017).

**Regla** (la que ya vale para el historial, decisión de la PR #205 en [`plan/decisiones.md`](../decisiones.md), «Aceptadas por delegación», 2026-12-01; precisa la fila del 2026-12-01 «Textos libres con datos personales», sin reemplazarla): los campos de la lista se reservan **salvo** con `incluirReservados`, que exige el rol `datos_reservados`, la autoridad y el motivo, y queda auditado. Con `incluirReservados` el expediente sale completo, «sin omisiones» (REQ-SUC-017). Sin `incluirReservados`, «[reservado]».

## Criterio de aceptación

- **Sin `incluirReservados`** (con el rol o sin él), el expediente para la autoridad saca como «[reservado]» cada uno de los campos de la lista; los jsonb, por ruta (`magnitud.detalle`, `no_aplica[].fundamento`, `causas[]`), sin cambiar la forma del objeto. **Con `incluirReservados: true`,** que ya exige el rol `datos_reservados` (403 sin él), la autoridad y el motivo (422 sin paquete si faltan, `validarPedido`), salen completos y la exportación queda auditada (técnico 8.4.2; contrato 7.6.4.2; REQ-SUC-017: «sin omisiones»).
- **Huellas:** sin `incluirReservados`, tampoco sale la huella individual de un campo reservado (decisión del 2026-12-01, [`plan/decisiones.md`](../decisiones.md), «Aceptadas por delegación»: huellas de textos reservados); la integridad se verifica con la huella de la tabla ya redactada en el manifiesto, como en la exportación general.
- **Un solo criterio:** la lista de campos reservados es la misma para la exportación general y para el expediente (una constante del dominio, citada con su artículo de la Ley 25.326), así un campo nuevo no queda reservado en una y abierto en la otra. Si alguno de estos campos todavía sale completo en la exportación general, se reserva también ahí.
- **Tests `REQ-SUC-017`** sin `incluirReservados` (con el rol y sin él) y con `incluirReservados: true` (completo y auditado), uno por cada campo de la lista (o uno que los recorra todos con un valor conocido y compruebe que no aparece en ningún archivo del paquete sin `incluirReservados`).
- Ningún test existente se afloja. `modulos/sucesos/SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Revisión de la PR #389 (T1-189), 2026-12-18.
- Ley 25.326, art. 2, 4 y 10; técnico 8.4.1.1 y 8.4.2; contrato 7.6.4.2, 7.6.5.2 y 24.3.3; [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-016 y REQ-SUC-017).

## Notas

- Creada el 2026-12-18 por [T1-355](T1-355-plan-seguimientos-de-las-pr-375-a-389.md). Humana: datos personales (Ley 25.326), como T1-189.
- Depende de T1-189 (PR #389, abierta), que trae los límites del expediente y la reserva de la exportación general. Las Notas de T1-189 no se editan desde este plan (su PR está abierta): esta tarea es la que cubre lo que T1-189 deja para después.
- **Requisitos:** REQ-SUC-017 es el que gobierna qué datos reservados salen en el expediente para una autoridad (autoridad y motivo registrados, auditado); REQ-SUC-016 (conservación con huellas verificables) se mantiene como en T1-189, que lleva los dos. REQ-SUC-024 (campos reservados de testigos y víctimas, consulta auditada) se evaluó y no se suma: lo cierra otra tarea y esta no cambia quién ve esos campos en la pantalla, solo lo que sale en el paquete.
- **Revisión de la #390 (2026-12-18), resuelta por delegación:** la regla es la de la decisión de la PR #205 (reservado salvo `incluirReservados`, que exige rol, autoridad y motivo, y queda auditado), así que no contradice la fila del 2026-12-01: la precisa (anotado en `plan/decisiones.md`). Se sacó el caso «con el rol, sin autoridad o motivo», que no se puede dar (`validarPedido` responde 422), y se completó la lista de campos.
