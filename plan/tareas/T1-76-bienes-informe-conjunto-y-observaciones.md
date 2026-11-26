---
id: T1-76
titulo: Bienes: cierre del informe conjunto y observaciones y discrepancias en una sola oportunidad
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-45]
requisitos: [REQ-BIE-003, REQ-BIE-005]
requiere_humano: true
---

## Objetivo

Cerrar el informe conjunto de existencia y estado ante el Concedente y registrar las observaciones, que caducan al cerrarlo. Hace caducar un derecho: lo aprueba una persona.

## Criterio de aceptación

- El informe no se cierra con bienes «no relevados».
- Una observación se guarda por bien con texto, fotos (huella, autor y hora de captura) y el dato del anexo que contradice; el bien queda «en discrepancia».
- Cerrado el informe inicial, una observación nueva de estado sobre un bien transferido se rechaza.
- Pasa REQ-BIE-003 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-44), con al menos un test que lo nombra en el título.
- Pasa REQ-BIE-005 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BIE.md](../requisitos/BIE.md)
- Contrato 6.1.3, 6.1.5, 6.3.5 y 5.2.7; circular 5, consulta 63; PBCG 4.2.1.8 y 4.2.1.9

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
