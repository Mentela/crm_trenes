---
id: T1-633
titulo: Sucesos: prioridad alta: la CNRT ve que se anuló un envío, sin ver el documento
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-553]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

Desde [T1-553](T1-553-sucesos-prioridad-alta-un-documento-que-nunca-se-mando-no-lo-ve-un-externo.md) la CNRT deja de ver un documento si todos sus envíos se anularon por `cargado_por_error` o `documento_equivocado`. El sistema le cree a quien anula: un documento que sí llegó puede salir de su vista, y el período pasa de cumplido a vencido sin explicación. **Tiene que estar antes del primer envío real.**

## Criterio de aceptación

- Por línea, tipo y período, un externo ve que se registró un envío, cuándo se registró, cuándo se anuló y la causa de la lista.
- **No ve** el id del documento ni del envío, la huella, el corte, el destinatario, el motivo escrito ni quién anuló. El documento sigue respondiendo 404, con la misma auditoría.
- Lo ve también cuando al período no le queda ningún documento visible, y sale en la exportación del módulo.
- Lo ven los mismos externos que hoy ven los documentos de esa línea, con el mismo alcance. Con test de uno sin alcance.
- El listado vacío ya no dice que no hay ninguno «con un envío registrado» cuando lo hubo y se anuló.
- Tests por ruta, atendidos con `crm_app`, vistos en rojo antes, para cada causa. La pantalla lo muestra, con su e2e. `SPEC.md` y OpenAPI al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.5.1 y 24; Ley 25.326, art. 4; REQ-SUC-014.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- Decidida por la sesión de revisión en la PR #623, 2026-12-30, por delegación. Con el rastro a la vista de la CNRT no hace falta que otra persona apruebe la anulación; sin esta tarea, sí haría falta.
