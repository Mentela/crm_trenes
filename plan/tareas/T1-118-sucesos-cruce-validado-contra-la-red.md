---
id: T1-118
titulo: Sucesos: el cierre del cruce irregular valida el cruce contra la red antes de publicarlo
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-41]
requisitos: []
requiere_humano: false
---

## Objetivo

Hoy sucesos guarda el `cruceId` del cierre como texto libre y lo publica sin validarlo. La revisión de la PR #133 (T1-41) mostró el riesgo: con ese dato, red ferroviaria da de baja un PaN.

## Criterio de aceptación

- Al registrar el cierre, si viene `cruceId`, se valida con `ConsultasDeRed` (de `@crm/red-ferroviaria/contratos`):
  - el PaN existe y está vigente;
  - está en la línea, el ramal y el km del suceso.
- Si no cumple, el cierre responde 422 con un motivo propio. Tests de los tres casos.

## Fuentes

- Revisión automática de la PR #133 (T1-41); ADR 0009.

## Notas

- Creada por T1-115 (2026-11-30).
