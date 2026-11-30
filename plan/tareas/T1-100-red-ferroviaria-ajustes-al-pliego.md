---
id: T1-100
titulo: Red ferroviaria: calificación vigente anterior al día, tipo de los pasos a nivel de Urquiza y campos fijos completables
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-12]
requisitos: [REQ-RED-013, REQ-RED-018]
requiere_humano: false
---

## Objetivo

Corregir tres puntos donde la implementación se apartó del texto de los requisitos, para quedar del lado del pliego.

## Criterio de aceptación

- REQ-RED-018: la calificación vigente de una obra de arte a una fecha es la **última anterior a ese día**, como dice el criterio: una inspección del mismo día rige desde el día siguiente. Se corrige el test que fijaba la lectura inclusiva y se quita de las Notas de T1-12 la marca «validar con el asesor» sobre ese punto.
- REQ-RED-013: en Urquiza, la columna tipo (p. 40–53) trae «paso a nivel» o «eje de estación». «Paso a nivel» se carga sin observar la fila, con tipo y carácter «sin dato» para relevar; «eje de estación» no se carga como paso a nivel y sale en el informe como referencia. El fixture de Urquiza imita la fuente.
- REQ-RED-013: los campos fijos de un paso a nivel que quedaron «sin dato» (provincia, tipo, carácter, denominación) se pueden completar **una sola vez** con un caso de uso auditado que registra el cambio con fundamento; un valor ya cargado no se pisa. Después de completarlo, el paso deja de salir en el listado para relevar.
- Una baja retroactiva de un paso a nivel se rechaza si hay acciones legales o señales colocadas con fecha igual o posterior a la baja (test).

## Fuentes

- `plan/requisitos/RED.md` (REQ-RED-013, REQ-RED-018)
- `docs/fuentes/hallazgos/13_PBCP_LU.md` (Urquiza, anexo 1 p. 40–53)
- Revisión de las PR #101, #104 y #105

## Notas

- Creada por T1-97 (2026-11-28), con los seguimientos de la revisión de la etapa 1 que el dueño mandó resolver ateniéndose al pliego.
