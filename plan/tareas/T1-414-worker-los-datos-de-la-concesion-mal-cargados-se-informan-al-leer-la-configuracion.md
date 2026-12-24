---
id: T1-414
titulo: Worker: los datos de la concesión mal cargados se informan al leer la configuración
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-389]
requisitos: []
requiere_humano: true
---

## Objetivo

Desde [T1-389](T1-389-worker-prioridad-alta-pasa-los-datos-de-la-concesion-a-stc-y-trafico.md) el worker no arranca si la toma de posesión no es posterior a la firma o si hay una línea que no es de las tres. Lo rechaza `crearTareasDeTrafico`, después de leer la configuración, y el mensaje no nombra la variable. Quien despliega corrige un problema y recién entonces se entera del siguiente.

## Criterio de aceptación

- Los dos errores salen al leer la configuración, junto con los demás problemas y en un solo mensaje que nombra la variable: `CONCESION_TOMA_DE_POSESION`, `CONCESION_FIRMA_DEL_CONTRATO` o `CONCESION_LINEAS`.
- La regla es la misma que usa `crearTareasDeTrafico`: la comparación es en fecha civil argentina.
- El test de REQ-BIE-003 que admite la firma y la toma de posesión el mismo día no se toca sin explicarlo en la PR: si las dos reglas no conviven, la tarea queda `bloqueada` con el motivo.
- Con datos válidos, el worker arranca igual que antes. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.2.1 inc. 1 y 7; 5.2.2 inc. 2.

## Notas

- **Sensible:** decide si arrancan los avisos de plazos.
- Seguimiento de la PR #434.
