---
id: T1-391
titulo: Red ferroviaria: los pasos a nivel cercanos de varias ubicaciones salen en una sola consulta
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: []
requisitos: [REQ-RED-013]
requiere_humano: false
---

## Objetivo

El tablero de sucesos pide los pasos a nivel cercanos de a uno, porque el puerto `ConsultasDeRed` solo tiene `pasosANivelCercanos` para una ubicación. Falta el método en lote. Quedó pendiente de T1-153 (PR #415).

## Criterio de aceptación

- `ConsultasDeRed` suma un método **opcional** que recibe varias ubicaciones (ramal, km, fecha y distancia) y devuelve los pasos de cada una, en el mismo orden (ADR 0009 §2: el puerto crece con métodos opcionales).
- Para cada ubicación da lo mismo que `pasosANivelCercanos`. Un test compara los dos con varios ramales, fechas distintas y la distancia justa.
- Hace una cantidad fija de consultas a la base, sin importar cuántas ubicaciones reciba. Un test las cuenta.
- Una ubicación inválida se rechaza con los mismos códigos. Una lista vacía da una lista vacía sin consultar. Hay un tope de ubicaciones por pedido, con su test.
- `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-013 ([plan/requisitos/RED.md](../requisitos/RED.md)); [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md), §2.
