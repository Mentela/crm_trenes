---
id: T1-695
titulo: Red ferroviaria: prioridad alta: las correcciones no muestran a otros los textos anteriores
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-611]
requisitos: [REQ-RED-007]
requiere_humano: true
---

## Objetivo

`GET /red/bajas-y-correcciones` ([T1-514](T1-514-red-ferroviaria-prioridad-alta-dar-de-baja-un-elemento-mal-cargado-antes-del-acta.md)) muestra los textos libres anteriores a una corrección, `antes.entre` y `ahora.entre`, a la CNRT, a los operadores, a los subcontratistas y a otras empresas. Los muestra aunque el texto se haya omitido del acta por nombrar a una persona. `textos-corregidos` les contesta 403 por ese mismo motivo.

## Criterio de aceptación

- Los textos libres anteriores los ve solo el concesionario, como ya pasa con `motivo` y `autor`.
- Los demás ven que hubo una corrección y qué campo cambió, sin el texto (test por rol, atendido con `crm_app`).
- Se revisan las otras lecturas de la red que muestren el valor anterior de un texto libre. La nota las lista.
- OpenAPI y `SPEC.md` al día.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 9; REQ-RED-007

## Notas

- **Sensible, prioridad alta, antes de la primera toma de posesión.** Al cerrarla lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Pedida por la sesión de revisión al probar la PR #661, 2026-12-31. La lectura es anterior a esa PR.
