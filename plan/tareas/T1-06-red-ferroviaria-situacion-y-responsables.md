---
id: T1-06
titulo: Red ferroviaria: situación de cada tramo y responsables de mantenimiento y circulación
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-05]
requisitos: [REQ-RED-005, REQ-RED-006]
requiere_humano: false
---

## Objetivo

Registrar la situación vigente de cada tramo (con su historia) y quién mantiene y quién gestiona la circulación en cada km, con el instrumento que lo respalda. Implementa la consulta inversa que pide el ADR 0009 §4 para que la autorización de la plataforma limite a un subcontratista a sus ramales.

## Criterio de aceptación

- Cada tramo tiene una situación vigente con fecha desde, causa y acto; un tramo no operativo solo pasa a «en operación» con la habilitación de la obra registrada; la consulta a una fecha pasada devuelve la que regía; cada cambio publica un evento con el tramo y las situaciones anterior y nueva.
- Cada km concesionado tiene exactamente un responsable de mantenimiento y uno de circulación vigentes (por defecto, el concesionario de la línea), con instrumento y vigencia; asignar un subcontratista exige la autorización del Concedente registrada.
- `ramalesAsignados(conexion, { empresa, fecha })` devuelve la lista de `{ linea, ramal }` que esa empresa mantiene u opera a esa fecha, con la firma exacta del ADR 0009 §4 para que `apps/api` la inyecte sin adaptador (T1-84). Granularidad: ramal.
- El puerto `ConsultasDeRed` crece con `situacion` y `responsables` (campos nuevos, sin romper a los consumidores) y `SPEC.md` lo documenta.
- Pasa REQ-RED-005 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-RED-006 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-84.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §4
- [plan/requisitos/RED.md](../requisitos/RED.md)
- PBCP San Martín anexo 1, p. 24, notas 1 a 6
- Contrato 21.1 y 21.2

## Notas

- Creada por T0-30 (planificación de la etapa 1).
