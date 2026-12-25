---
id: T1-501
titulo: Sucesos: prioridad alta: la auditoría guarda un compromiso con sal en vez de las huellas de lo exportado
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-471]
requisitos: [REQ-PLA-003, REQ-SUC-014]
requiere_humano: true
---

## Objetivo

La auditoría guarda la huella de cada exportación hecha con los datos reservados y la de los datos del registro semestral. Quien reciba la exportación final sin los reservados puede probar un nombre y ver si da la misma huella ([T1-469](T1-469-worker-prioridad-alta-la-exportacion-final-sin-reservados-no-lleva-datos-del-personal.md)). **Tiene que estar antes de la primera exportación con reservados sobre datos reales y antes del primer registro semestral real.**

## Criterio de aceptación

- Las huellas van a una tabla reservada e inalterable del módulo, con una sal aleatoria de 32 bytes distinta por registro.
- La auditoría lleva el id de esa fila y el SHA-256 de la sal más las huellas, en un formato fijo y documentado, como en el [ADR 0020](../../docs/adr/0020-anclas-con-registro-con-sal-sin-revelar-la-cola-de-depurados.md). No cambia la cadena ni el ADR 0015.
- Alcanza a las exportaciones hechas con los reservados y a `huellaDatos` del registro semestral. La huella del PDF emitido queda como está: prueba qué se mandó a la CNRT.
- Tests: con la sal, el compromiso se comprueba; si cambia una huella, falla; y ni la sal ni las huellas salen en la exportación pedida sin los reservados.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 4; contrato 7.6.4.2; técnico 9.2.6; REQ-PLA-003 y REQ-SUC-014.

## Notas

- **Sensible, prioridad alta:** es la prueba de qué se le entregó a la autoridad.
- T1-498 hace lo mismo en ambiente. Conviene hacer esta primero.
- Pedida por la sesión de revisión en la PR #514, 2026-12-25.
