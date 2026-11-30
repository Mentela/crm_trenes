---
id: T1-118
titulo: Sucesos: el cierre del cruce irregular valida el cruce contra la red antes de publicarlo
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-41, T1-120]
requisitos: []
requiere_humano: false
---

## Objetivo

Hoy sucesos guarda el `cruceId` del cierre como texto libre y lo publica sin validarlo. La revisión de la PR #133 (T1-41) mostró el riesgo: con ese dato, red ferroviaria da de baja un PaN.

## Criterio de aceptación

- Al registrar el cierre, si viene `cruceId`, se valida con la consulta de PaN por id que suma T1-120 en `ConsultasDeRed` (de `@crm/red-ferroviaria/contratos`). El cierre se acepta solo si el PaN existe, está vigente y está en la línea y el ramal del suceso, con el **mismo km**. La consulta se hace con la fecha del cierre. La tolerancia es igualdad exacta, el mismo criterio que T1-41 exige al suscriptor (motivo `cruce-en-otro-km`), y queda pendiente de validar con el asesor.
- Si la validación falla, el cierre responde 422 con un motivo propio. Hay un test por caso:
  - mismo PaN, se acepta;
  - otro PaN del ramal en otro km, 422;
  - PaN vigente de otro ramal (u otra línea) con el mismo km, 422;
  - PaN inexistente, 422;
  - PaN dado de baja, 422.

## Fuentes

- Revisión automática de la PR #133 (T1-41); ADR 0009.

## Notas

- Reformulada por T1-119 (2026-11-30), según la revisión de la #139. El riesgo de baja sin validar lo cierra T1-41 con el criterio de km que le sumó T1-119 en la revisión de la #141 (el suscriptor rechaza `cruce-en-otro-km`); la implementación de la PR #133 todavía no lo tenía. Esta tarea es una defensa en profundidad del lado de sucesos.

- Creada por T1-115 (2026-11-30).
