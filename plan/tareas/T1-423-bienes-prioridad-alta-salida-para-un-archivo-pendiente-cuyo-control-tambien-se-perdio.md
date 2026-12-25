---
id: T1-423
titulo: Bienes: prioridad alta: salida para un archivo pendiente cuyo control también se perdió
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-400, T1-417]
requisitos: [REQ-BIE-005, REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Desde [T1-400](T1-400-bienes-prioridad-alta-la-conciliacion-de-los-pdf-del-acta-no-marca-nada-si-el-almacen-no-es-el-correcto.md), una foto o un PDF pendiente que falta en el almacén no se da por perdido si también falta el archivo guardado más cercano, que sirve de control. Queda pendiente y el trabajo falla cada hora. El cierre manual de fotos ([T1-398](T1-398-bienes-prioridad-alta-cierre-manual-de-las-fotos-perdidas-con-registro.md)) usa el mismo control y tampoco lo destraba, y para los PDF no hay cierre manual. **Tiene que estar antes de la primera toma de posesión** (condición de la sesión de revisión para la PR #441): ahí se firman las actas y se cierran los informes iniciales.

## Criterio de aceptación

- Cierre manual de fotos: si el control más cercano se perdió, se usa el siguiente que esté bien de cada lado. Hacen falta uno anterior y uno posterior; con uno solo no se cierra.
- El pedido dice qué control se salteó. Quien confirma lo ve, sin datos de otra empresa, y queda en la auditoría.
- Los PDF del acta y de sus comunicaciones tienen la misma salida: la pide una persona, con motivo, y la confirma otra.
- Quien pide no confirma: 403, y también lo impide la base.
- El archivo guardado que se perdió queda registrado como tal, para que alguien lo investigue. No se marca `fallida` solo.
- Con el almacén equivocado no se cierra nada, con test contra dos buckets.
- Al cerrar la pendiente, la conciliación siguiente termina bien si no queda otra trabada.
- **De paso** (revisión de la PR #535): al importar un anexo, el recorte de la descripción a 4.000 (`src/dominio/anexos.ts`, `recortar`) no parte un emoji ni otro carácter de dos unidades. Hoy se guarda U+FFFD; el original queda entero en `origen_texto`. Con su test.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 6.3.5; REQ-BIE-005 y REQ-BIE-006; [plan/decisiones.md](../decisiones.md), 2026-12-24, «Fotos perdidas de las observaciones».

## Notas

- **Sensible, prioridad alta:** es evidencia del acta firmada y del estado de los bienes recibidos.
- Pedida por la sesión de revisión en la PR #441, 2026-12-24. Si no entra en una PR, se parte en fotos y PDF.
