---
id: T1-61
titulo: API: exportación completa en formato abierto con la cadena de auditoría verificable
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-56, T1-60]
requisitos: [REQ-PLA-011]
requiere_humano: false
---

## Objetivo

Exponer la entrega de datos del final de la concesión: todos los esquemas exportados con `@crm/db` (T1-56) más la cadena de auditoría y su verificación.

## Criterio de aceptación

- La exportación incluye todos los esquemas y la auditoría, con un manifiesto único de huellas.
- La verificación recalcula la cadena de auditoría con `@crm/auditoria` y detecta una alteración.
- La ruta exige un permiso de administración, corre como trabajo (no en el request) y queda auditada.
- Pasa REQ-PLA-011 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-56), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/PLA.md](../requisitos/PLA.md)
- Técnico 9.2.6
- `plataforma/auditoria/src/verificar.ts`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
