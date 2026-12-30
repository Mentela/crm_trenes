---
id: T1-600
titulo: Sucesos: prioridad alta: presentar el expediente con la firma del operador requerida y no obtenida
etapa: 1
modulo: modulos/sucesos
estado: bloqueada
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
- **Bloqueada: la decide Lorenzo, porque cambia un requisito.** El criterio de REQ-SUC-011 dice hoy: «con una sola firma el acta queda pendiente y el expediente no se presenta». Esta tarea permitiría presentarlo con la firma del concesionario y la constancia del requerimiento.
- **Pregunta:** ¿se puede presentar el expediente así, para no vencer el plazo cuando el operador no firma? Si la respuesta es sí, una PR aparte cambia ese criterio y la tarea pasa a `lista`. Si es no, se descarta y el expediente espera las dos firmas, como hoy.
- Pedida por la sesión de revisión en la PR #607, 2026-12-29, con la condición de frenarla si cambiaba un requisito. «Interpretación: validar con el asesor».
