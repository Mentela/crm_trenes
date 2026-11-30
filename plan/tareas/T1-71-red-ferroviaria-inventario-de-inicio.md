---
id: T1-71
titulo: Red ferroviaria: inventario de inicio congelado en el acta de TdP y discrepancias para el informe inicial
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-17, T1-41, T1-120]
requisitos: [REQ-RED-022, REQ-RED-023]
requiere_humano: true
---

## Objetivo

Congelar la red al labrar el acta de TdP y registrar las discrepancias con el pliego para el informe inicial. Fija un derecho (el escudo de los dos primeros años) y caduca otro (observaciones fuera de término): lo aprueba una persona.

## Criterio de aceptación

- Al registrar el acta de TdP se congela una versión de toda la red (tramos, situación, clases, velocidades, superestructura, PaN, OdA y calificaciones) con su huella; editarla falla.
- La comparación entre el inventario de inicio y la red vigente a una fecha lista por elemento qué atributo empeoró y desde cuándo.
- Corregir un dato del pliego deja valor original, nuevo, fuente del relevamiento y autor; el listado de discrepancias por línea sale para el informe inicial; cerrado el informe inicial, una observación nueva de estado sobre un elemento del inventario inicial se rechaza como fuera de término.
- Pasa REQ-RED-022 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-RED-023 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- Contrato 6.1.1 a 6.1.6, 6.3.5, 9.6.7 y 1.1.1.78; circular 2, C63; circular 5, C112 y C125

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
