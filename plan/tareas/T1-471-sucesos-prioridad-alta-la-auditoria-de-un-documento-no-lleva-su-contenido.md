---
id: T1-471
titulo: Sucesos: prioridad alta: la auditoría de un documento no lleva su contenido
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-455]
requisitos: [REQ-SUC-016, REQ-SUC-017]
requiere_humano: true
---

## Objetivo

`documentoAuditado` (`src/aplicacion/expediente.ts`) guarda en la auditoría el contenido, la huella y el motivo de cada documento no reservado. Los formularios /02 y /05 llevan los nombres y los legajos del personal, y la auditoría sale entera en la exportación final. **Tiene que estar antes de cargar documentos con datos reales:** lo auditado no se puede quitar después.

## Criterio de aceptación

- La auditoría de todo documento lleva ids, tipo, versión, si es reservado y las claves del contenido. No lleva los valores, la huella ni el motivo.
- El contenido y el motivo siguen en `sucesos.versiones_de_documento`, que no se borra: con la auditoría se llega a la versión exacta. Con test.
- Se revisa qué otros textos de `TEXTOS_LIBRES` y `HUELLAS_DE_TEXTOS_RESERVADOS` audita el módulo en claro. Los que puedan nombrar a una persona salen también, si el dato queda en su tabla; los que no se cambian se listan en Notas con el motivo.
- Los eventos publicados se revisan con la misma regla.
- Los asserts que hoy exigen el contenido en la auditoría pasan a exigir lo nuevo, sin ser más débiles, y la PR los nombra.
- Un test carga un /02 y un /05 por la API y comprueba que ningún nombre ni legajo aparece en la auditoría ni en el outbox. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4, 9 y 10; PETG, 06-221 y 06-224; técnico 9.2.6; REQ-SUC-016 y REQ-SUC-017.

## Notas

- **Sensible, prioridad alta:** datos personales en un registro que no se puede corregir.
- Pedida por la sesión de revisión en la PR #472, 2026-12-25. Ya pasaba antes de T1-455.
