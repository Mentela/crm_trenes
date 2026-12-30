---
id: T1-619
titulo: Red ferroviaria: anular una acción legal cargada por error
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-422]
requisitos: [REQ-RED-014]
requiere_humano: true
---

## Objetivo

Una acción legal cargada en el paso equivocado no se puede sacar, y ese paso deja de figurar entre los expuestos a sanción (anexo IV, 5.3.3). **Va antes de registrar acciones legales reales.**

## Criterio de aceptación

- Se anula con motivo obligatorio y no se borra. Deja de contar a toda fecha, el paso vuelve a los expuestos y en la historia legal figura como anulada. Vale antes y después del acta.
- Repetirla responde 409. Se puede volver a cargar la misma acción.
- Solo el concesionario con alcance. Un paso ajeno y uno inexistente dan el mismo 403.
- La auditoría y el evento no llevan textos.
- Una acción anulada no frena la baja del paso ([T1-100](T1-100-red-ferroviaria-ajustes-al-pliego.md)).
- Una fecha anterior al inicio del paso no se rechaza, pero la respuesta lo avisa.
- Tests por ruta, atendidos con `crm_app`, vistos en rojo antes. OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-014; anexo IV, 5.3.3.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- El aviso de la fecha anterior al paso va también en «Qué mirar».
- Decidida por la sesión de revisión en la PR #613, 2026-12-29, por delegación.
