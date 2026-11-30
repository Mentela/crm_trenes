---
id: T1-120
titulo: Red ferroviaria: consulta de un paso a nivel por id en el contrato para otros módulos
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-41]
requisitos: []
requiere_humano: false
---

## Objetivo

Sumar a `ConsultasDeRed` (`src/contratos.ts`) una consulta que, dado el id de un paso a nivel, devuelva si existe, si está vigente a una fecha, y su línea, ramal y km. Sucesos la usa en T1-118 para validar el cruce antes de publicar el cierre.

## Criterio de aceptación

- `pasoANivel(conexion, { id, fecha })` devuelve `{ id, linea, ramal, km, vigente }`, o `null` si no existe.
- Tests: un PaN vigente, uno dado de baja antes de la fecha y un id inexistente.
- La consulta respeta el ADR 0009: solo lectura y sin exponer tablas.

## Fuentes

- Revisión de la #139 (sesión de revisión); [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md).

## Notas

- Creada por T1-119 (2026-11-30).
