---
id: T1-108
titulo: Ambiente: comunicación fuera de plazo como «cumplido tarde» y edición con vencimiento recalculado sin error de permisos
etapa: 1
modulo: modulos/ambiente
estado: hecha
depende: [T1-79]
requisitos: []
requiere_humano: false
---

## Objetivo

Seguimientos de la revisión de la PR #121 (T1-79).

## Criterio de aceptación

- Si el aviso del pasivo preexistente no conocido o la respuesta a un pedido de la AC sale fuera de plazo, el reloj muestra `cumplido_tarde`, no `cumplido`, como en sucesos y como ya modela `Cumplimiento` en `src/dominio/comunicaciones.ts`. Test de cada caso.
- Al editar un pedido o un pasivo después del envío, si el vencimiento recalculado cambia (por ejemplo, porque se cargó un feriado nuevo), la edición responde 409 con un motivo propio, no un 42501 de la base. Test de dominio o de aplicación con el calendario de feriados inyectado como dependencia (hoy los feriados están fijos en el código; si para inyectarlo hay que cambiar otro paquete, la tarea se bloquea y lo anota).

## Fuentes

- Revisión de la PR #121 (sesión de revisión, 2026-11-28).

## Notas

- Creada por T1-104 (2026-11-30). El segundo punto hoy no se puede dar porque los feriados están fijos en el código. Hay que resolverlo antes de que se puedan editar.
- Plan (T1-108, 2026-11-30): 1) dominio: `estadoDelRelojConEnvio` (con envío, su cumplimiento; sin él, el estado del reloj) y `exigirVencimientoIntacto` (409 `vencimiento-recalculado`) en `src/dominio/comunicaciones.ts`; `vencimientoDelAviso`, `estadoDelAviso`, `vencimientoDelPedido` y `estadoDelPedido` reciben el calendario de hábiles (por omisión, solo feriados nacionales). 2) aplicación: `DependenciasDeLineaDeBase.calendarioAdministrativo` opcional (`calendarioDe` en `aplicacion/comun.ts`), usado al registrar, clasificar, editar y leer pasivos y pedidos; la edición de un pasivo comunicado o de un pedido respondido compara el vencimiento recalculado con el guardado antes de escribir. 3) OpenAPI: `reloj.estado` suma `cumplido_tarde`.
- Hecho: el reloj del pasivo comunicado tarde y del pedido respondido tarde muestra `cumplido_tarde` (al enviar, al leer y en el listado); a tiempo, `cumplido`. La edición posterior al envío que recalcula otro vencimiento responde 409 `vencimiento-recalculado` en vez del 42501 del trigger; con el mismo vencimiento la corrección sale. El calendario se inyecta dentro del módulo, sin tocar `@crm/plazos` (ya aceptaba cargas por año). Tests: `src/dominio/comunicaciones.test.ts`, `pasivosDetectados.test.ts`, `pedidos.test.ts` y `src/http/comunicaciones.test.ts` (integración contra la base real con un asueto cargado).
- Cambio de un test existente: en `src/http/comunicaciones.test.ts`, los dos casos «enviada después del vencimiento/plazo» esperaban `reloj.estado: "cumplido"`; ahora esperan `cumplido_tarde`, que es justamente lo que pide esta tarea (el assert no se afloja: cambia al valor nuevo y exacto).
- Pendiente fuera del módulo: `apps/api` todavía arma las dependencias sin `calendarioAdministrativo`, así que en producción rigen solo los feriados nacionales calculados. Cargar los feriados puente y asuetos por año (y pasarlos) es otra tarea de `apps/api` o de configuración.
- Revisión: no había herramienta para lanzar subagentes revisores en esta sesión; la revisión de código y seguridad (rol de `revisor-codigo` y `revisor-seguridad`) se hizo sobre el diff en la misma sesión, sin hallazgos críticos ni altos (no cambia autorización, entradas ni SQL).
