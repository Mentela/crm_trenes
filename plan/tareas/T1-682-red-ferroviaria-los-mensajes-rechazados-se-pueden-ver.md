---
id: T1-682
titulo: Red ferroviaria: los mensajes rechazados se pueden ver
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-611]
requisitos: []
requiere_humano: true
---

## Objetivo

Cuando sucesos cierra un cruce, la red le da la baja. Si el aviso llega tarde y el cruce cambió, la red lo rechaza y lo guarda en `mensajes_rechazados`, que ninguna ruta muestra. El cruce puede quedar abierto en la red sin que nadie lo sepa.

## Criterio de aceptación

- Una ruta lista los mensajes rechazados, por páginas: el tipo de evento, sobre qué objeto es, el motivo y la fecha. Sin datos de personas (test).
- La ve quien puede corregir la red, según su línea y su ramal. Los demás reciben 403 (tests).
- Se distingue el que ya se resolvió, por ejemplo porque el cruce se dio de baja a mano (test).
- Tests por ruta, atendidos con `crm_app`. OpenAPI y `SPEC.md` al día.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-004; Ley 25.326, art. 9
- La nota de [T1-656](T1-656-eventos-una-entrega-agotada-queda-a-la-vista-y-se-puede-reencolar.md), «El orden», caso 2

## Notas

- **Sensible, prioridad media, antes de cargar datos reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- El caso sale de leer el código: primero se reproduce.
- Pedida por la sesión de revisión al leer la PR #663, 2026-12-31. No la frenó.
