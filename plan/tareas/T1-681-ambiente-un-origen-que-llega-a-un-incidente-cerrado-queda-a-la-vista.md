---
id: T1-681
titulo: Ambiente: un origen que llega a un incidente cerrado queda a la vista
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-665]
requisitos: []
requiere_humano: true
---

## Objetivo

Un suceso abre un incidente ambiental. Si después se corrige y suma un derrame, y ese aviso llega cuando el incidente ya se cerró, ambiente lo ignora sin dejar rastro. Nadie se entera de que falta la comunicación a Seguridad del Trabajo.

## Criterio de aceptación

- Un origen nuevo que llega a un incidente cerrado queda a la vista en el incidente, y dice qué comunicación falta (test con el evento real, llegando tarde).
- **No lo reabre solo.** Lo decide una persona.
- Un origen que ya estaba, o el mismo evento repetido, no deja nada nuevo (test).
- Queda auditado. En lo que se muestra no hay datos de personas.
- Si la pantalla tiene que cambiar, pasa por el flujo de pantallas del repo, con su test e2e.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-004; las citas de `modulos/ambiente/src/aplicacion/incidentes.ts` sobre la comunicación de un derrame
- La nota de [T1-656](T1-656-eventos-una-entrega-agotada-queda-a-la-vista-y-se-puede-reencolar.md), «El orden», caso 1

## Notas

- **Sensible, prioridad media, antes de cargar datos reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- El caso sale de leer el código: primero se reproduce.
- Pedida por la sesión de revisión al leer la PR #663, 2026-12-31. No la frenó.
