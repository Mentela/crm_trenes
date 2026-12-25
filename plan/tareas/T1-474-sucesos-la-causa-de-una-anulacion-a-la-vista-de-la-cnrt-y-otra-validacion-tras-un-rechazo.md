---
id: T1-474
titulo: Sucesos: la causa de una anulación, a la vista de la CNRT, y otra validación tras un rechazo
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-452]
requisitos: [REQ-SUC-014, REQ-SUC-018]
requiere_humano: true
---

## Objetivo

Con [T1-452](T1-452-sucesos-anular-un-envio-a-la-cnrt-mal-registrado.md) se puede anular un envío a la CNRT. Quedan dos problemas. La CNRT ve que un período pasa de cumplido a vencido sin ninguna explicación. Y si un envío se rechazó porque se cargó un acuse equivocado, el envío correcto ya no se puede validar: el período queda «cumplida tarde». **Tiene que estar antes del primer envío real a la CNRT.**

## Criterio de aceptación

- Anular pide una causa de una lista: «rebotó», «cargado por error», «documento equivocado» u «otra». Es obligatoria y la CNRT la ve. El motivo escrito y quién anuló siguen reservados.
- Si el envío rechazado se anula y se registra otro del mismo período, ese otro se puede validar una vez más. Lo decide un Jefe de UP distinto de quien lo registró, con el rechazo anterior y su fundamento a la vista.
- Con un segundo rechazo no hay otra validación. Sin anular el rechazado, tampoco.
- El rechazo sigue en el historial. La base exige las mismas reglas.
- `SPEC.md` («Relojes») deja de decir que nadie puede validar un envío: desde [T1-461](T1-461-identidad-los-jefes-de-up-del-realm-de-desarrollo-ven-todas-las-empresas-de-sus-lineas.md) pueden los dos Jefes de UP del entorno de pruebas.
- Tests vistos en rojo por cada regla, y con dos conexiones para la validación y la anulación a la vez. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.5.1, 24 y 24.1.3.1; técnico 8.4.1; anexo IV 5.5; REQ-SUC-014 y REQ-SUC-018.

## Notas

- **Sensible:** plazos y presentaciones ante la autoridad. Prioridad media.
- Pedida por la sesión de revisión en la PR #476, 2026-12-25. La pantalla es de [T1-451](T1-451-sucesos-emitir-enviar-y-validar-el-parte-y-el-registro-desde-la-pantalla.md).
