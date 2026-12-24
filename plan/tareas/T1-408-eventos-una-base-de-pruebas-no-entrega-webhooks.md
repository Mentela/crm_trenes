---
id: T1-408
titulo: Eventos: una base de pruebas no entrega webhooks
etapa: 1
modulo: plataforma/eventos
estado: lista
depende: [T1-402]
requisitos: []
requiere_humano: true
---

## Objetivo

Los datos de prueba publican sus eventos en el outbox como cualquier otro. Si alguien crea una suscripción sobre esa base, el despachador manda afuera accidentes y comunicaciones que no existieron.

## Criterio de aceptación

- Con la marca `entorno=pruebas`, el despachador no hace ningún pedido HTTP a una suscripción externa. Los suscriptores internos siguen recibiendo los eventos.
- Si la marca existe y no se puede leer, tampoco entrega. Sin la marca, entrega como hoy.
- Lo que no se entregó queda registrado con su motivo, no como entregado, y no se acumula en reintentos.
- El worker (`crm_worker`) puede leer la marca de una base de pruebas. Un test de punta a punta con un destino HTTP comprueba que no llega nada.
- `SPEC.md` al día. `pnpm verificar` en verde.

## Notas

- **Sensible:** decide qué sale del sistema. Lo pidió la sesión de revisión en la PR #429, 2026-12-24.
- «Sin la marca, entrega como hoy» se acepta porque producción siempre tiene su marca: sin ella no arranca la API (T1-385) y, cuando entre T1-386, tampoco el worker. T1-386 va antes del primer despliegue.
- Si el permiso de `crm_worker` obliga a tocar `apps/datos-de-prueba`, va antes, en su propia tarea.
