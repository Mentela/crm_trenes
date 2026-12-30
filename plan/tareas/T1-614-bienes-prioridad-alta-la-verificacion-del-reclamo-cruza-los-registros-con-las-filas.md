---
id: T1-614
titulo: Bienes: prioridad alta: la verificación del reclamo cruza los registros con las filas
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-372, T1-369]
requisitos: [REQ-BIE-006, REQ-BIE-007]
requiere_humano: true
---

## Objetivo

La verificación de un reclamo no compara los registros encadenados con las filas: una comunicación o una confirmación borrada no se ve. La del inventario ya lo hace ([T1-216](T1-216-bienes-la-verificacion-del-inventario-inicial-cruza-la-auditoria-y-compara-la-fila-con-el-congelamiento.md)). **Va antes de la primera toma de posesión.**

## Criterio de aceptación

- Un registro sin fila, una fila sin registro o dos filas con el mismo registro dan no íntegro, con alerta y auditoría. Los registros de cambio de calificación que agrega [T1-627](T1-627-bienes-congelar-asienta-cada-reclamo-cuya-calificacion-cambia.md) no tienen fila propia y no cuentan como «sin fila»: un reclamo sano no sale alterado. La que entre segunda de las dos tareas lo prueba con un reclamo que tenga los dos tipos de registro.
- Se comparan con su registro la `huella_del_acta` de cada comunicación, a qué constatación apunta cada fila y los datos del reclamo.
- En el inventario se comparan también las columnas que la nota de [T1-372](T1-372-bienes-la-verificacion-de-la-constatacion-del-reclamo-mira-el-historial-de-la-clave-de-cada-pdf.md) da por no comparadas y sí están en el registro.
- Lo que no está en ningún registro queda listado en el `SPEC.md` como límite.
- También cruza la marca «anterior a la toma de posesión» de [T1-369](T1-369-bienes-el-congelamiento-del-inventario-inicial-marca-las-constataciones-anteriores-a-la-tdp.md) con su registro de auditoría, en las dos direcciones. Si falta una de las dos cosas, el reclamo no sale íntegro. Hoy, borrar la marca salteando los triggers devuelve el escudo del 9.6.7 sin aviso. Con test de cada sentido. Que la marca hoy no quite el escudo, porque otra toma de posesión más temprana pasó a regir, no es una alteración.
- Tests por ruta, atendidos con `crm_app`, vistos en rojo antes. OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-BIE-006 y REQ-BIE-007; contrato 9.6.7 y 34.3.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Decidida por la sesión de revisión en la PR #612, 2026-12-29, por delegación.
