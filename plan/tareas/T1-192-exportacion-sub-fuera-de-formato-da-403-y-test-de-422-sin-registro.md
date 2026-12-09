---
id: T1-192
titulo: Exportación: un sub fuera de formato da 403 en el caso de uso y el test de 422 comprueba que no registra nada
etapa: 1
modulo: modulos/exportacion
estado: hecha
depende: [T1-148]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Seguimientos bajos de la revisión de la PR #201 (T1-148):

- La migración `0003-pedido-congelado-por-estado.sql` (T1-166, en `origin/desarrollo`) exige con `pedido_por_formato_de_sub` y `resuelto_por_formato_de_sub` que el `sub` esté recortado, en minúsculas, con `^[a-z0-9][a-z0-9._:@-]*$` y hasta 255 caracteres. Si el token trae un `sub` que no lo cumple, pedir, aprobar o rechazar llegan a la base y el CHECK responde 500 en vez de un error de dominio.
- El test `REQ-PLA-011: sin motivo o sin decir si incluye los reservados da 422 y no registra nada` (`modulos/exportacion/src/aplicacion/pedidos.test.ts`, línea 83 de la rama `origin/tarea/T1-148`) solo comprueba el 422.

## Criterio de aceptación

- Pedir, aprobar y rechazar validan el `sub` del usuario en el caso de uso (`src/aplicacion/`), antes de escribir, con la misma regla que los CHECK de la migración 0003, y responden `ErrorDeDominio` 403 (`plataforma/nucleo/src/errores.ts`) sin registrar, auditar ni publicar nada.
- Tests con REQ-PLA-011 en el título: un `sub` con mayúsculas, con espacios, con caracteres fuera del patrón y de más de 255 caracteres da 403 en las tres acciones, sin fila en `exportacion.pedidos` ni en el outbox.
- El test del 422 comprueba también lo que dice su título: no queda fila en `exportacion.pedidos` ni registro de auditoría del pedido. Se suma el assert, no se cambia el título para que diga menos (CLAUDE.md: los tests no se aflojan).

## Fuentes

- Revisión de la PR #201 (T1-148), seguimientos del 2026-12-01.
- Técnico 9.2.6; REQ-PLA-011; ADR 0016; T1-166 (los CHECK del formato del `sub`).
- Código en `origin/desarrollo` (`f0c899d`): `modulos/exportacion/db/migraciones/0003-pedido-congelado-por-estado.sql`. Casos de uso y tests en `origin/tarea/T1-148`.

## Notas

- Creada por T1-186 (2026-12-01). Humana porque depende de T1-148 (humana, PR #201 abierta).
- No se cruza con T1-184 (misma carpeta, otras reglas: orden de fechas y `'infinity'`); si se toman a la vez, la segunda se rebasa sobre la primera.
- Plan (T1-192, 2026-12-09): (1) tests de dominio de `validarSubDelUsuario` con los casos del `check`; (2) test de
  integración de las tres acciones con un `sub` fuera de formato, contando filas de `exportacion.pedidos`, auditoría y
  outbox antes y después; (3) sumar al test del 422 el mismo conteo; (4) `validarSubDelUsuario` en `src/dominio/` y
  llamarla desde `src/aplicacion/pedidos.ts`.
- Hecho: `validarSubDelUsuario` (`src/dominio/pedido.ts`) aplica la regla de `pedido_por_formato_de_sub` y
  `resuelto_por_formato_de_sub` (recortado, minúsculas, `^[a-z0-9][a-z0-9._:@-]*$`, a lo sumo 255) y lanza
  `ErrorDeDominio` 403 `usuario-fuera-de-formato`. `pedirExportacion` la llama antes de validar la entrada y de abrir la
  transacción; `aprobarPedido` y `rechazarPedido` la llaman dentro de la transacción, después de cuatro ojos y antes del
  update, así una variante del id de quien pidió ("U-Ana", " u-ana") sigue respondiendo `cuatro-ojos` (test existente) y
  la transacción se revierte sin escribir, auditar ni publicar. Un `sub` fuera de formato sobre un pedido de otra
  empresa sigue dando 404; sobre uno ya resuelto da 403 (la regla va antes de `validarTransicion`).
- El test del 422 ahora prueba los dos casos de su título (sin motivo; sin decir si incluye los reservados) y comprueba
  que no cambian las filas de `exportacion.pedidos`, de la auditoría de pedidos ni del outbox de exportación.
- La descripción OpenAPI del 403 (`src/http/esquemas.ts`) nombra `usuario-fuera-de-formato`.
- REQ-PLA-011 sigue `en-curso`: esta tarea no completa la exportación con la cadena de auditoría verificable.
- Revisión: esta sesión no tiene herramienta para lanzar subagentes; se revisó el diff con los criterios de
  `revisor-codigo` y `revisor-seguridad`, sin hallazgos críticos ni altos.
