---
id: T1-634
titulo: Web: e2e de la lista de envíos anulados en la pantalla de remisión
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-633]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

Probar en el navegador que quien ya no ve un documento ve que hubo un envío y que se anuló. La API y la pantalla son de [T1-633](T1-633-sucesos-prioridad-alta-la-cnrt-ve-que-se-anulo-un-envio.md) (PR #630); este test sale de esa PR porque `apps/web/e2e` la frenaba entera.

## Criterio de aceptación

- `apps/web/e2e/remision-a-la-cnrt.spec.ts` comprueba que la pantalla muestra la lista «Envíos anulados» de la línea, con la causa, cuándo se registró el envío y cuándo se anuló, y que no muestra el documento, su huella, el motivo ni quién lo anuló (test REQ-SUC-014).
- Sin envíos anulados, la lista no aparece y la pantalla queda como hoy (test).
- La API de prueba (`apps/web/e2e/api-documentos-a-la-cnrt-falsa.ts`) contesta `GET /sucesos/envios-a-la-cnrt/anulados` con la forma que publica el módulo.
- Se ve en rojo sin la lista. Los tests de e2e que ya están no se aflojan. `pnpm --filter @crm/web e2e` y `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.5.1 y 24; Ley 25.326, art. 4

## Notas

- Pedida por la sesión de revisión en la PR #630, 2026-12-30. **Va antes del primer envío real a la CNRT.**
- Toca `apps/web/e2e`, que es de los archivos de control: la integra Lorenzo. Es sensible: al cerrarla lleva la sección «Para la revisión final», tema 2, prioridad media.
- La primera versión de la rama de T1-633 ya traía este test (commit `75255765`): sirve de punto de partida.
