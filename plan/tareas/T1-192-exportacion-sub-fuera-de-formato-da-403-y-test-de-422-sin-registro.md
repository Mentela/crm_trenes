---
id: T1-192
titulo: Exportación: un sub fuera de formato da 403 en el caso de uso y el test de 422 comprueba que no registra nada
etapa: 1
modulo: modulos/exportacion
estado: lista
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
