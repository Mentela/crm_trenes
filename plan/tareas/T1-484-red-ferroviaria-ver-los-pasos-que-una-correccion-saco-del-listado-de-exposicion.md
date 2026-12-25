---
id: T1-484
titulo: Red ferroviaria: ver los pasos que una corrección sacó del listado de exposición
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-446]
requisitos: [REQ-RED-014]
requiere_humano: true
---

## Objetivo

Desde [T1-446](T1-446-red-ferroviaria-prioridad-alta-corregir-una-obra-de-arte-y-la-condicion-legal-desde-el-principio.md), una persona del concesionario puede corregir como «mal cargado» un paso no autorizado, y el paso deja de figurar en el listado de exposición a la multa, también para fechas pasadas. Queda en la historia de cada paso, pero nadie lo ve si no lo busca.

## Criterio de aceptación

- Aparte de los expuestos, se listan los pasos vehiculares que rigen a la fecha, que alguna vez figuraron «no autorizado» y que por una corrección «mal cargado» dejaron de figurar así, sin acción legal iniciada. Están los que pasaron a «sin dato» y los que pasaron a «autorizado».
- De cada uno se ve qué decía, qué dice, desde cuándo, el día en que se registró la corrección y el motivo. No se muestra quién la hizo.
- No se les calcula multa ni se suman a los expuestos.
- No figuran los que se autorizaron con un «cambio» común: es un hecho nuevo, con su antecedente. Con test.
- Lo leen los mismos roles, con el mismo alcance, que el listado de exposición. OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Anexo IV 5.3.3; REQ-RED-014.

## Notas

- **Sensible:** exposición a una multa. Prioridad media. No frena la primera toma de posesión.
- Pedida por la sesión de revisión en la PR #489, 2026-12-25: no hace falta que la corrección la confirme otra persona, porque se puede volver a corregir y deja historia; hace falta que se note.
