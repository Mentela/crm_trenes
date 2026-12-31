---
id: T1-678
titulo: API: cerrar un aviso porque se recuperó el acceso
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-674]
requisitos: []
requiere_humano: true
---

## Objetivo

[T1-674](T1-674-operacion-motivo-propio-para-la-carpeta-que-se-volvio-a-poder-leer.md) agrega el motivo para la carpeta que se volvió a poder leer. La ruta que cierra un aviso lo tiene que aceptar.

## Criterio de aceptación

- La ruta acepta los motivos que valen para el tipo de ese aviso. El nuevo, en el aviso de una exportación sin borrar, da 422 y el aviso sigue abierto (tests).
- La lista de avisos y el OpenAPI conocen el motivo nuevo y dicen cuándo se usa.
- Tests por ruta, atendidos con `crm_app`.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md), punto 6 y enmienda del 2026-12-31
- `apps/api/src/avisosDeOperacion.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Pedida por la sesión de revisión al leer la PR #666, 2026-12-31.
