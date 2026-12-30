---
id: T1-645
titulo: Red ferroviaria: prioridad alta: la baja por cierre de cruce se reintenta si la auditoría está ocupada
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: []
requisitos: [REQ-RED-014]
requiere_humano: true
---

## Objetivo

Cuando sucesos cierra un cruce irregular, la red lo da de baja sola. El suscriptor toma todo `ErrorDeDominio` como un rechazo definitivo. Con el tope de [T1-640](T1-640-auditoria-prioridad-alta-tope-general-de-espera-de-la-cabeza.md), una auditoría ocupada también es un `ErrorDeDominio` (503): la baja se perdería y el cruce seguiría figurando abierto. **Va antes de integrar T1-640.**

## Criterio de aceptación

Tests vistos en rojo antes.

- Si el caso de uso falla con un `ErrorDeDominio` de estado 500 o más, el suscriptor falla: no queda nada en `mensajes_rechazados` y el evento se reintenta. Entregado otra vez, da la baja una sola vez. El test simula el 503, porque el tope todavía no está.
- Un rechazo de verdad (4xx) sigue como hoy: `cruce-inexistente` o `baja-rechazada`, sin reintento.
- Se revisan los demás suscriptores y tareas del módulo que atrapan `ErrorDeDominio`: la nota dice cuáles son y por qué están bien.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-014; ADR 0003
- `modulos/red-ferroviaria/src/aplicacion/cierreDeCruce.ts`, el `catch` de `aplicar`

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Se reprodujo con el suscriptor real y la auditoría tomada por otra conexión.
- La encontró la revisión de la PR #641, 2026-12-30.
