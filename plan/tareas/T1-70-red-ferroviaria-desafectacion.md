---
id: T1-70
titulo: Red ferroviaria: desafectación y afectación de tramos con reloj de 30 días
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-17, T1-41, T1-120]
requisitos: [REQ-RED-032]
requiere_humano: true
---

## Objetivo

Registrar los pedidos de desafectación de tramos ante el Concedente, con su reloj de respuesta, y el cambio de alcance que produce un acto de desafectación o afectación. Cambia el alcance de la concesión y es un pedido ante el Concedente: lo aprueba una persona.

## Criterio de aceptación

- Un pedido sobre un tramo con un pedido de Obra Adicional en curso se rechaza.
- El pedido abre un reloj de 30 días corridos para la respuesta del Concedente.
- Una desafectación o afectación aprobada cambia el alcance desde la fecha del acto, conserva la historia y el tramo deja de contarse en los totales y en la capa de la concesión desde esa fecha.
- Pasa REQ-RED-032 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- Contrato 6.2.1, 6.3.1 a 6.3.7 y 7.4.1; circular 5, C62

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
