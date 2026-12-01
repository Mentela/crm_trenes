---
id: T1-157
titulo: Plan: orden de la descarga de la exportación y ajustes de la revisión de la PR 171
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan lo que dejó la revisión de la PR #171 (T1-150) sobre el módulo de exportación: el orden de los controles de la descarga y ajustes menores a tareas que todavía no se tomaron.

## Criterio de aceptación

- Ajustes a tareas existentes:
  - T1-149 (hallazgo medio, seguridad): la descarga verifica, en este orden, la autorización (rol), la empresa del pedido y `pedido_por`, y recién después el vencimiento (`marcarVencido` y 409 `pedido-vencido`). Ningún rechazo de acceso escribe nada. Tests: un usuario de otra empresa sobre un pedido vencido recibe 404 sin cambio de estado ni auditoría a su nombre; otro usuario de la misma empresa que no lo pidió, 404 sin escritura.
  - T1-149: `marcarVencido` idempotente con `update` condicional por estado (`estado = 'listo' and vence_el <= ahora`), con test concurrente de la tarea programada y la descarga (una sola transición y una sola auditoría); el test del barrido usa el criterio en instante (`vence_el <= ahora`), no «vence hoy».
  - T1-126: `fallido` se suma a los estados con los que el trabajo termina sin cambiar el pedido.
  - T1-147: tests de SQL directo de que `empresa_id` no cambia y de que la empresa de `resuelto_por` es la del pedido y queda congelada.
- `plan/decisiones.md`: queda una sola fila del pendiente de crear el rol `crm_exportacion` y `DATABASE_URL_EXPORTACION` en `infra/`, `docker-compose.yml` y CI (se unieron las dos).
- Ninguna tarea nueva; ninguna automática depende de una humana (T0-30 inst. 9, ADR 0012).
- `node herramientas/tareas.mjs` y `pnpm trazabilidad` pasan.

## Fuentes

- Revisión de la PR #171, 2026-12-01.
- `CLAUDE.md`; `plan/decisiones.md`; ADR 0015 y 0016.

## Notas

- Creada el 2026-12-01; `hecha` al integrarse.
- Corregida por T1-158 (2026-12-01, revisión de la PR #175): la frase del otro usuario de la misma empresa decía «404 (o 403 según la convención del módulo)»; queda 404, como en T1-149.
