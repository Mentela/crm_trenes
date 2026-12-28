---
id: T1-532
titulo: Sucesos: prioridad alta: el fundamento del descarte de un hecho relevante va a una tabla reservada
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-473, T1-501]
requisitos: [REQ-SUC-006]
requiere_humano: true
---

## Objetivo

El fundamento con que se descarta un hecho relevante queda escrito en claro en la auditoría, que no se puede corregir y sale entera en la exportación final. Puede nombrar a una persona. Lorenzo aprobó el 2026-12-28 que se guarde en una tabla protegida y que la auditoría solo lo mencione. **Tiene que estar antes de cargar datos reales de sucesos.**

## Criterio de aceptación

- En `plan/requisitos/SUC.md`, el criterio de aceptación de REQ-SUC-006 cambia «descartarlo exige un fundamento que queda en la auditoría» por «descartarlo exige un fundamento que queda guardado sin poder cambiarse, y la auditoría lo referencia». Nada más del requisito cambia.
- El fundamento va a la tabla reservada del módulo, como los demás textos ([T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md)), con la columna de origen marcada `reservado`. La auditoría lleva el id y el evento no lo lleva.
- La tabla no admite cambios ni borrados con la credencial de la aplicación, con un test sobre la base.
- Quien hoy puede leer el fundamento lo sigue leyendo en la ficha y en el expediente, con los mismos permisos.
- La exportación final pedida sin los reservados no lleva el fundamento, tampoco por el suceso ni por el reloj, que hoy también lo guardan.
- Lo ya escrito en la auditoría no se toca. La migración vale con datos ya cargados.
- Tests con REQ-SUC-006 en el título, por ruta y atendidos con `crm_app`: el texto no está en la auditoría ni en el evento, y la referencia lleva al fundamento. Si un assert existente pide el texto en la auditoría, cambia porque cambió el requisito, y la nota dice qué exigía y qué exige.
- `modulos/sucesos/SPEC.md` al día en todos los lugares que dicen dónde queda el fundamento. `pnpm verificar` en verde.

## Fuentes

- Contrato 24.3.1 y 24.3.3; Ley 25.326, arts. 4 y 10; REQ-SUC-006.

## Notas

- **Sensible, prioridad alta:** lo que entra en la auditoría no se puede sacar. Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Cambia el texto de un requisito. Si `pr.mjs` la frena por eso, espera a Lorenzo.
- Aprobada por Lorenzo en la sesión de revisión, 2026-12-28.
