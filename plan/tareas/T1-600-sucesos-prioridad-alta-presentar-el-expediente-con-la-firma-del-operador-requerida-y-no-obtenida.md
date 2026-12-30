---
id: T1-600
titulo: Sucesos: prioridad alta: presentar el expediente con la firma del operador requerida y no obtenida
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-405]
requisitos: [REQ-SUC-011, REQ-SUC-012]
requiere_humano: true
---

## Objetivo

Con operador, el expediente no se presenta sin el acta conjunta firmada por los dos. Si el operador no firma, vence el plazo de 5 días hábiles, y ese plazo no puede depender de que otro quiera firmar. SO-PE-001 V.5 manda «requerir la firma» del personal de la operadora. Ya pasa hoy, y desde [T1-405](T1-405-sucesos-un-convenio-de-pasajeros-cuenta-como-operador-en-la-investigacion-y-en-el-cierre.md) alcanza también a los sucesos vinculados a un convenio. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- El expediente se puede presentar con el acta conjunta firmada por el Jefe de UP y la constancia de que se le requirió la firma al operador: a quién, cuándo, por qué medio y el comprobante.
- Queda marcado «firma del operador pendiente», a la vista en el detalle y en lo que se presenta.
- Vale solo para la presentación. El cierre sigue pidiendo el acta y el informe conjuntos firmados por los dos, con un test.
- La firma puede llegar después, con su fecha, sin tocar lo presentado.
- Tests por ruta, atendidos con `crm_app`, vistos en rojo antes. OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde, y e2e si cambia una pantalla.

## Fuentes

- SO-PE-001 V.5 y V.3.8; SO-001 IV.4.5; técnico 8.3.2, 8.3.3 y 8.3.6; REQ-SUC-011 y REQ-SUC-012.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- **Decidida por Lorenzo el 2026-12-30:** sí, el expediente se puede presentar con la constancia de que se le pidió la firma al operador. La [T1-628](T1-628-plan-el-expediente-con-la-firma-del-operador-pendiente.md) cambia el criterio de REQ-SUC-011, que pasa a `en-curso`, y esta tarea lo vuelve a `hecho`.
- Los tests de hoy con una sola firma siguen valiendo, porque no tienen la constancia: ningún assert se afloja.
- Pedida por la sesión de revisión en la PR #607, 2026-12-29, con la condición de frenarla si cambiaba un requisito. «Interpretación: validar con el asesor».
