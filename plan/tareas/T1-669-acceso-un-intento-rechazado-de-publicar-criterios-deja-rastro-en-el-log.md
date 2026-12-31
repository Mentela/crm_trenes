---
id: T1-669
titulo: Acceso: un intento rechazado de publicar criterios deja rastro en el log
etapa: 1
modulo: modulos/acceso
estado: lista
depende: [T1-640]
requisitos: []
requiere_humano: true
---

## Objetivo

Un intento rechazado de publicar criterios de acceso se audita. Si la auditoría está ocupada, contesta 503 y no queda en ningún lado quién lo intentó.

## Criterio de aceptación

- En ese caso el log dice quién lo intentó (el id) y sobre qué versión, sin nombres ni textos (test con la cabeza tomada de verdad).
- Se revisan las demás consultas y pedidos rechazados del módulo que se auditan, y se les da el mismo tratamiento. La nota dice cuáles.
- El pedido sigue contestando 503 con su espera. Nada queda publicado.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; Ley 25.326, art. 9
- `modulos/acceso/src/aplicacion/criterios.ts`

## Notas

- **Sensible, prioridad media, antes de cargar datos reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Pedida por la sesión de revisión al leer la PR #641, 2026-12-31.
