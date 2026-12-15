---
id: T1-184
titulo: Exportación: las fechas del pedido respetan el orden de los estados y la base rechaza infinity
etapa: 1
modulo: modulos/exportacion
estado: hecha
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
- Plan (2026-12-09): 1) tests de SQL directo como `crm_app` en `src/db/migraciones.test.ts`, uno por regla de orden, uno por columna para `infinity`/`-infinity` y los de transiciones válidas; 2) test de la migración ante filas que no cumplen (`src/db/migracion0005.test.ts`, como el de la 0003); 3) migración `0005`; 4) título del test de `pedido.test.ts`; 5) `SPEC.md`.
- Hecho (2026-12-09):
  - `db/migraciones/0005-fechas-en-orden-y-finitas.sql`: `check` `orden_en_curso_tras_resolucion` (`en_curso_en >= resuelto_en`), `orden_listo_tras_en_curso` (`listo_en >= en_curso_en`), `orden_fallido_tras_lo_anterior` (`fallido_en >= coalesce(listo_en, en_curso_en, resuelto_en)`: además de lo que pide el criterio, ordena el `listo → fallido` de T1-149 tras `listo_en`), `orden_vencido_tras_listo` (`vencido_en >= listo_en`) y `fechas_finitas` (`isfinite` en las siete columnas de fecha). Antes de los `add constraint`, el patrón de la 0003: cuenta las filas con fechas infinitas y las fuera de orden y falla con 23514, mensaje y pista, sin corregirlas.
  - PostgreSQL evalúa los `check` por orden alfabético de nombre: `fechas_finitas` va antes que los `orden_*` y que `resuelto_despues_de_pedido`, así que un `-infinity` se informa como fecha infinita. Los tests esperan el SQLSTATE 23514 y el nombre del `check` (`constraint` del error).
  - Tests: 8 de orden y transiciones válidas y 6 de fechas infinitas en `src/db/migraciones.test.ts`; 2 de la migración ante filas que no cumplen en `src/db/migracion0005.test.ts`. El test de `pedido.test.ts` cambió solo el título (otro id que empieza igual sigue pudiendo resolver); el caso de las mayúsculas ya lo cubre el test anterior del mismo `describe`. Ningún test existente se tocó en sus asserts.
  - REQ-PLA-011 sigue `en-curso`: es la entrega completa al final de la concesión y tiene otras tareas abiertas.
- Seguimiento para otra tarea (no se toca acá, sería editar tests existentes): `src/aplicacion/avance.test.ts` fija el reloj del trabajo en 2027-03-01 y `src/http/descarga.test.ts` en 2027-06-01, pero `aprobarPedido` escribe `resuelto_en` con el `now()` de la base. Con `orden_en_curso_tras_resolucion`, desde el 2027-03-01 esos tests darán 23514 al entrar en curso. Conviene que los tests fijen el reloj relativo a la fecha real (o que la resolución use el mismo reloj que el avance). En producción vale lo mismo para un reloj del worker atrasado respecto de la base: el caso de uso falla con 23514 y el trabajo reintenta; `marcarEnCurso` podría tomar `greatest(ahora, resuelto_en)` como ya hace con `en_curso_en`.
- Revisión: no hubo herramienta de subagentes en esta sesión; la revisión del diff (código y SQL) se hizo en el mismo contexto, sin hallazgos críticos ni altos; el seguimiento de arriba es el único riesgo encontrado.
