---
id: T1-77
titulo: Bienes: inventario inicial firmado en el acta de TdP y línea de base de los dos primeros años
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-76]
requisitos: [REQ-BIE-006, REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Congelar el inventario inicial con las constancias de firma del acta de TdP y comparar contra él durante los dos primeros años. Fija el escudo del contrato 9.6.7: lo aprueba una persona.

## Criterio de aceptación

- El inventario se congela en una versión fechada con la huella de su contenido y las constancias de firma de las tres partes; los bienes en discrepancia salen así; después no se modifica y la verificación detecta una alteración.
- Dados un bien y una fecha se obtienen su estado inicial y el actual; solo un estado peor se marca «deterioro respecto del inicio».
- Un reclamo de la AC dentro de los 2 años sobre un bien sin deterioro queda señalado no sancionable con la cita del 9.6.7.
- Pasa REQ-BIE-006 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BIE-007 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BIE.md](../requisitos/BIE.md)
- Contrato 5.4.2, 9.6.7 y 1.1.1.158; circular 5, consultas 121 a 125

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
