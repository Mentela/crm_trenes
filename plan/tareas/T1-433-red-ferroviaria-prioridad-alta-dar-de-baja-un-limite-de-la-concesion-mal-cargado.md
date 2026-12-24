---
id: T1-433
titulo: Red ferroviaria: prioridad alta: dar de baja un límite de la concesión mal cargado
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-379]
requisitos: [REQ-RED-007, REQ-RED-033]
requiere_humano: true
---

## Objetivo

Un límite de la concesión se carga por la aplicación ([T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md)), pero si está mal no hay cómo sacarlo. Decide qué tramos, estaciones y obras quedan marcados fuera de la concesión. **Tiene que estar antes de la primera toma de posesión** (condición de la sesión de revisión para la PR #442).

## Criterio de aceptación

- Antes del Acta de TdP de la línea, el rol `concesionario` con alcance sobre el ramal da de baja un límite, con motivo obligatorio (422 si falta). Los demás roles solo leen (403).
- No se borra: quedan la versión, la auditoría y el evento. No hay ruta `DELETE`.
- Lo que se cargó con ese límite no puede quedar contradiciéndolo: las marcas de «fuera de la concesión» de tramos, estaciones y obras se recalculan en la misma transacción, o responde 409 y dice qué hay que corregir antes.
- Después del acta responde 409: es un cambio de extensión, con acto y confirmación de otro usuario ([T1-382](T1-382-red-ferroviaria-rutas-de-los-cambios-de-extension-con-acto-y-confirmacion.md)).
- El inventario congelado no cambia, con test.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Circular 5, C62; contrato 5.4.2 y 6.2.1; REQ-RED-007 y REQ-RED-033.

## Notas

- **Sensible, prioridad alta:** mueve qué queda dentro de la concesión.
- Pedida por la sesión de revisión en la PR #442, 2026-12-24.
