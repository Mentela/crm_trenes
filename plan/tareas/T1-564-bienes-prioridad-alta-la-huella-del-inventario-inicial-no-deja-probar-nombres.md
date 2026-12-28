---
id: T1-564
titulo: Bienes: prioridad alta: la huella del inventario inicial no deja probar nombres
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-536, T1-557]
requisitos: [REQ-BIE-005, REQ-PLA-003]
requiere_humano: true
---

## Objetivo

La huella del inventario inicial sale en el acta, en la auditoría, en el evento y en el pedido. Con ella y con los datos que no son reservados se puede rearmar el contenido y probar nombres de personas hasta acertar, aunque el contenido salga tapado. **Tiene que estar antes de la primera toma de posesión:** después la huella ya está impresa en el acta y no se puede cambiar.

## Criterio de aceptación

- Al pedir el congelamiento se genera un valor al azar de 32 bytes (`randomBytes`). Se guarda en el pedido, en una columna marcada `reservado`, y entra en el contenido como un campo más, `sal`. La huella sigue siendo el SHA-256 del JSON canónico: el [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md) no cambia.
- Al confirmar y al mirar el pedido se usa el valor guardado. Un pedido nuevo lleva otro valor.
- Un pedido abierto antes de la migración no se puede confirmar: 409, se rechaza y se pide de nuevo.
- El valor no va a la auditoría, al evento, al log ni a una columna de otra tabla.
- Quien no puede leer los nombres tampoco lee el valor por la API. La nota lista cada ruta que devuelve el contenido y a qué roles.
- Quien tiene el contenido completo, con el valor, puede verificar la huella por su cuenta. La exportación con los reservados lo lleva.
- La verificación de un inventario ya congelado sin el valor da lo mismo que hoy.
- Test: con el contenido tapado y todos los nombres correctos, pero sin el valor, no se obtiene la huella. Test: el valor no aparece en ningún archivo exportado sin los reservados.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; Ley 25.326, arts. 4 y 9; REQ-BIE-005 y REQ-PLA-003.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Decidida por la sesión de revisión en la PR #574, 2026-12-28, por delegación. «Interpretación: validar con el asesor».
