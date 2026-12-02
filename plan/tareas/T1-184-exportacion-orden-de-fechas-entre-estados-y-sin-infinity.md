---
id: T1-184
titulo: Exportación: las fechas del pedido respetan el orden de los estados y la base rechaza infinity
etapa: 1
modulo: modulos/exportacion
estado: lista
depende: [T1-149]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Seguimientos bajos de la revisión de la PR #195 (T1-166, integrada) sobre `exportacion.pedidos`. La `0003-pedido-congelado-por-estado.sql` exige `resuelto_en >= pedido_en` (`resuelto_despues_de_pedido`) y que `en_curso_en` no retroceda entre reintentos, pero no ordena las demás fechas entre estados (`en_curso_en`, `listo_en`, `fallido_en`, `vencido_en` respecto de `resuelto_en` y entre sí), y ninguna columna de fecha rechaza `'infinity'` ni `'-infinity'`, que PostgreSQL acepta en `timestamptz` y dejarían un pedido que nunca vence o que se resolvió antes de todo. Además, el título del test de `src/dominio/pedido.test.ts` (línea 114 en `origin/desarrollo`) dice «aunque su id difiera solo en mayúsculas de otro», pero compara `usuario:anabel` con `usuario:ana`, que difieren en letras, no en mayúsculas.

## Criterio de aceptación

- Migración nueva (no se editan las integradas): `check` o trigger que exigen, cuando están cargadas, `en_curso_en >= resuelto_en`, `listo_en >= en_curso_en`, `fallido_en >= en_curso_en` (o `>= resuelto_en` si nunca entró en curso), `vencido_en >= listo_en`, y `isfinite(...)` en todas las columnas de fecha. Antes de los `add constraint`, el mismo patrón de la `0003`: cuenta las filas que no cumplen y falla con mensaje y pista (23514), sin corregirlas.
- Tests de SQL directo como `crm_app`, con REQ-PLA-011 en el título, uno por regla: cada fecha fuera de orden falla, `'infinity'` y `'-infinity'` fallan en cada columna, y las transiciones válidas siguen pasando. Cada test espera el SQLSTATE que corresponde y lo dice.
- El test de `pedido.test.ts:114` pasa a tener un título que dice lo que prueba (otro id que empieza igual sigue pudiendo resolver), sin cambiar sus asserts; si se quiere el caso de las mayúsculas, va en un test nuevo (un id que solo difiere en mayúsculas es la misma persona y da `cuatro-ojos`).
- Ningún test existente se afloja.

## Fuentes

- Revisión de la PR #195 (T1-166), seguimientos de las 13:50 del 2026-12-01.
- Código en `origin/desarrollo`: `modulos/exportacion/db/migraciones/0002-pedidos.sql` y `0003-pedido-congelado-por-estado.sql`; `src/dominio/pedido.test.ts`.
- Técnico 9.2.6; [ADR 0016](../../docs/adr/0016-pedido-de-exportacion-completa-paquete-y-contrato.md); REQ-PLA-011.

## Notas

- Creada por T1-181 (2026-12-01). `requiere_humano: true`: todo `modulos/exportacion` lo integra una persona (T1-147, T1-148, T1-149, T1-166).
- Va después de T1-149, que suma su propia migración (listo → fallido con `archivo-no-disponible`) y las fechas de esa transición.
