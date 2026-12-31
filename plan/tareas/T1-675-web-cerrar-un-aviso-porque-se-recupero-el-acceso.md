---
id: T1-675
titulo: Web: cerrar un aviso porque se recuperó el acceso
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-678]
requisitos: []
requiere_humano: true
---

## Objetivo

La pantalla de los avisos tiene que ofrecer el motivo de [T1-674](T1-674-operacion-motivo-propio-para-la-carpeta-que-se-volvio-a-poder-leer.md).

## Criterio de aceptación

- El aviso de la carpeta ilegible ofrece el motivo nuevo, y el texto dice que antes hay que mirar que adentro no quede ninguna «crm-exportacion-». El de una exportación sin borrar no lo ofrece (tests).
- «Carpeta borrada a mano» deja de usarse para decir que se recuperó el acceso.
- Un aviso cerrado con ese motivo dice que se recuperó el acceso, no que se borró algo (test).
- Pasa por el flujo de pantallas del repo, con su test e2e.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md), punto 6 y enmienda del 2026-12-31
- `apps/web/src/logica/avisosDeOperacion.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Pedida por la sesión de revisión al leer la PR #666, 2026-12-31.
