---
id: T1-446
titulo: Red ferroviaria: prioridad alta: corregir una obra de arte y la condición legal de un paso desde el principio
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-419]
requisitos: [REQ-RED-013, REQ-RED-017, REQ-RED-033]
requiere_humano: true
---

## Objetivo

Lo que [T1-419](T1-419-red-ferroviaria-prioridad-alta-corregir-los-datos-de-un-paso-a-nivel-y-de-una-obra-de-arte.md) deja afuera. De una obra de arte no se puede corregir nada: ni el km ni los datos que trae el listado. Y la condición legal de un paso a nivel se corrige solo desde un día posterior al inicio de la vigente: si se cargó mal, ese primer día queda mal, y no se puede volver a «sin dato». **Tiene que estar antes de la primera toma de posesión:** ese día se congela el inventario.

## Criterio de aceptación

- Se corrigen el km de una obra de arte y los datos que trae el listado, con los mismos dos casos que un paso a nivel: «estaba mal cargado», con motivo, vale desde el principio; «cambió tal día», con fecha, vale desde ese día.
- La condición legal de un paso admite también «estaba mal cargado» desde el principio, y volver a «sin dato». El listado de exposición a la multa refleja la corrección, también al leerlo a una fecha pasada, con test.
- Nada se pisa ni se borra: queda qué decía antes, quién lo cambió, cuándo y por qué. La lectura a una fecha da lo que regía ese día, en todos los que leen esos datos.
- Volver a importar el mismo listado no deshace la corrección ni duplica la obra.
- Escribe solo el rol `concesionario`, con alcance sobre la línea o el ramal; los demás roles solo leen (403). Motivo obligatorio (422 si falta). No hay ruta `DELETE`.
- Un km que pasa al otro lado de un límite de la concesión es un cambio de extensión: 422. El inventario congelado con el acta no cambia, con test.
- El inventario que congela el Acta de TdP lleva la condición legal de cada paso con su antecedente, o «sin dato». Una corrección posterior no cambia lo congelado, con test. Que esté congelada no saca a un paso del listado de exposición a la multa.
- Lo que se ve antes de confirmar el acta (`seCongela.sinDato`) cuenta los pasos sin condición legal. Corregir una obra de arte o una condición legal que rige el día del acta, con el acta pendiente, frena la confirmación con 409.
- Un test cubre el cierre de cruce sin `cruceId` sobre un paso con el km corregido.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2, 6.1.4 a 6.1.6 y 9.6.7; anexo IV 5.3 y 5.3.3; REQ-RED-013, REQ-RED-017 y REQ-RED-033.

## Notas

- **Sensible, prioridad alta:** la condición legal decide si un paso se expone a la multa, y lo que no se corrija antes del acta queda en la línea de base. Hoy la condición legal no se congela: el anexo IV 5.3, que incluye la multa del 5.3.3, sanciona «en los términos de la cláusula 9.6.7», así que tiene que quedar qué se sabía ese día (sesión de revisión, PR #460, 2026-12-24).
- Sale de [T1-419](T1-419-red-ferroviaria-prioridad-alta-corregir-los-datos-de-un-paso-a-nivel-y-de-una-obra-de-arte.md) (PR #460), 2026-12-24: juntas no entraban en una PR revisable.
- Si no entra en una PR, se parte en obras de arte y condición legal, sin dar por cumplida la condición del handoff hasta que estén las dos.
