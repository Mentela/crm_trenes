---
id: T1-419
titulo: Red ferroviaria: prioridad alta: corregir los datos de un paso a nivel y de una obra de arte
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-379]
requisitos: [REQ-RED-013, REQ-RED-014, REQ-RED-033]
requiere_humano: true
---

## Objetivo

[T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md) corrige la protección, la zona urbana y las señales de un paso a nivel. No corrige su km ni los datos que trae el anexo (denominación, provincia, tipo, carácter), ni nada de una obra de arte: la base no les guarda versiones y pisarlos perdería la historia. Un dato completado a mano tampoco se puede volver a cambiar. **Tiene que estar antes de la primera toma de posesión** (condición de la sesión de revisión para la PR #442): ese día se congela el inventario, y un error que no se corrigió antes queda en la línea de base.

## Criterio de aceptación

- Se pueden corregir el km, la denominación, la provincia, el tipo y el carácter de un paso a nivel, también los que se completaron a mano, y los datos de una obra de arte que trae el listado, con su km.
- La condición legal de un paso (autorizado con su antecedente, no autorizado o sin dato) tiene su ruta. Ya guarda versiones: se usa `cambiarCondicionLegalDePasoANivel`. El listado de exposición a la multa refleja la corrección.
- La corrección distingue dos casos. «Estaba mal cargado»: con motivo, vale desde el principio de la versión equivocada. «Cambió tal día»: con fecha, vale desde ese día.
- Nada se pisa ni se borra. Queda registrado qué decía antes, quién lo cambió, cuándo y por qué. La lectura a una fecha anterior a un cambio sigue dando lo que regía ese día, con test.
- El texto que imprime el anexo se conserva. Volver a importar el mismo listado no deshace la corrección ni duplica la fila.
- Escribe solo el rol `concesionario`, con alcance sobre la línea o el ramal; la AC, la CNRT y los demás roles solo leen (403). Motivo obligatorio (422 si falta). No hay ruta `DELETE`.
- El inventario congelado con el acta no cambia, con test.
- Un km que pasa al otro lado de un límite de la concesión es un cambio de extensión: 422.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2, 6.1.4 a 6.1.6 y 9.6.7; anexo IV 5.3.3 (paso vehicular no autorizado sin acciones legales iniciadas: 10.000 UP); REQ-RED-013, REQ-RED-014 y REQ-RED-033.

## Notas

- **Sensible, prioridad alta:** el tipo y la autorización de un paso deciden si se expone a la multa.
- Pedida por la sesión de revisión en la PR #442, 2026-12-24. Si no entra en una PR, se parte en pasos a nivel y obras de arte.
