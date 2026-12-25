---
id: T1-443
titulo: Red ferroviaria: leer las líneas sin ramales y los límites de la concesión
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-379]
requisitos: [REQ-RED-007]
requiere_humano: false
---

## Objetivo

Los límites de la concesión se cargan por la aplicación ([T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md)), pero no hay ruta para leerlos. Tampoco se ve una línea que todavía no tiene ramales. Quien carga no puede comprobar qué cargó.

## Criterio de aceptación

- Una lectura de las líneas de la empresa incluye las que no tienen ramales.
- Una lectura de los límites de un ramal, con su km, su tipo y su vigencia, paginada.
- Las dos respetan empresa, línea y ramal: lo que está fuera del alcance no se revela (404 o ausente, como en el resto del módulo), con test.
- Tests por ruta atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Circular 5, C62; REQ-RED-007.

## Notas

- Prioridad media. Va antes de [T1-433](T1-433-red-ferroviaria-prioridad-alta-dar-de-baja-un-limite-de-la-concesion-mal-cargado.md) o junto: para dar de baja un límite hay que poder verlo.
- Pedida por la sesión de revisión en la PR #457, 2026-12-24.
