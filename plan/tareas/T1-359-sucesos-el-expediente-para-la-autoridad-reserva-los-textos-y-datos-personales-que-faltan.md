---
id: T1-359
titulo: Sucesos: el expediente para la autoridad reserva, sin el rol datos_reservados, los textos libres y los datos personales que todavía salen completos
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-189]
requisitos: [REQ-SUC-016]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #389 (T1-189), 2026-12-18. T1-189 reserva en la exportación general los textos libres que faltaban y deja el resto para después. Sin el rol `datos_reservados`, el expediente para una autoridad (`POST /sucesos/:id/exportacion`) todavía saca completos:

- `sucesos.magnitud.detalle` y `sucesos.no_aplica[].fundamento`;
- la descripción de las medidas;
- los fundamentos de las normalizaciones;
- las conclusiones de los informes;
- `demandas_del_suceso.copia_nombre`;
- `comunicaciones_del_suceso.destinatario` y `constancia`.

Son textos libres que pueden llevar nombres, documentos o datos de salud de las personas del suceso, y datos de contacto de los destinatarios (Ley 25.326, art. 2, 4 y 10: datos personales y sensibles, con el deber de confidencialidad). Los registros del suceso se conservan y se exportan con huellas verificables (técnico 8.4.1.1; contrato 7.6.5.2 y 24.3.3; REQ-SUC-016).

## Criterio de aceptación

- **Sin el rol `datos_reservados`,** el expediente para la autoridad saca como «[reservado]» cada uno de los campos de la lista (verificar los nombres exactos de tablas y columnas en el código y en `TEXTOS_LIBRES`, `modulos/sucesos/src/dominio/exportacion.ts`, al tomarla). **Con el rol,** salen completos.
- **Huellas:** sin el rol, tampoco sale la huella individual de un campo reservado (decisión del 2026-12-01, [`plan/decisiones.md`](../decisiones.md), «Aceptadas por delegación»: huellas de textos reservados); la integridad se verifica con la huella de la tabla ya redactada en el manifiesto, como en la exportación general.
- **Un solo criterio:** la lista de campos reservados es la misma para la exportación general y para el expediente (una constante del dominio, citada con su artículo de la Ley 25.326), así un campo nuevo no queda reservado en una y abierto en la otra. Si alguno de estos campos todavía sale completo en la exportación general, se reserva también ahí.
- **Tests `REQ-SUC-016`** con el rol y sin él, uno por cada campo de la lista (o uno que los recorra todos con un valor conocido y compruebe que no aparece en ningún archivo del paquete sin el rol).
- Ningún test existente se afloja. `modulos/sucesos/SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Revisión de la PR #389 (T1-189), 2026-12-18.
- Ley 25.326, art. 2, 4 y 10; técnico 8.4.1.1; contrato 7.6.5.2 y 24.3.3; [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-016).

## Notas

- Creada el 2026-12-18 por [T1-355](T1-355-plan-seguimientos-de-las-pr-375-a-389.md). Humana: datos personales (Ley 25.326), como T1-189.
- Depende de T1-189 (PR #389, abierta), que trae los límites del expediente y la reserva de la exportación general. Las Notas de T1-189 no se editan desde este plan (su PR está abierta): esta tarea es la que cubre lo que T1-189 deja para después.
