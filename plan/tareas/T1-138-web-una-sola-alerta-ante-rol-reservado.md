---
id: T1-138
titulo: Web: ante el rol reservado no habilitado queda una sola alerta, la de asignación de roles
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-109]
requisitos: []
requiere_humano: false
---

## Objetivo

Cerrar lo que encontró la revisión automática de la PR #154 (T1-109, ya integrada). Ante el 403 `rol-reservado-no-habilitado`, la pantalla muestra dos alertas que se contradicen: la franja nueva de asignación de roles (`AvisoDeRolNoHabilitado`, montada en `src/shell/Shell.tsx`) y el aviso de sesión o de permiso que arma la pantalla con el error del pedido. Tiene que quedar una sola, la de asignación de roles.

## Criterio de aceptación

- Con el 403 `rol-reservado-no-habilitado` (`CODIGO_ROL_RESERVADO_NO_HABILITADO` de `@crm/ui`), las pantallas de `apps/web` no muestran su propio aviso de error para ese pedido (p. ej. `motivoDelError` de `src/logica/ramales.ts` y el selector de alcance de `src/shell/ramales.tsx`, o el que haya señalado la revisión): solo queda la franja de `AvisoDeRolNoHabilitado`, con `role="alert"`. Los demás 403 y el 401 siguen mostrando su aviso.
- Test de componente (`// @vitest-environment jsdom`, junto a `src/sesion/rolNoHabilitado.test.tsx`) que monta la shell con una respuesta 403 `rol-reservado-no-habilitado` y espera exactamente una alerta, la de «Asignación de roles», y ningún texto de sesión vencida ni de «Tu rol no permite…».
- e2e de `apps/web` en verde (la compuerta lo exige al tocar `apps/web`).

## Fuentes

- Revisión automática de la PR #154 (T1-109), 2026-11-30.
- Decisión del 403 en `plan/decisiones.md` (2026-11-30, RFC 9110); estándar de UI de delta4c-dev (un solo mensaje por problema).

## Notas

- Creada por T1-128 (2026-11-30). Los avisos de las pantallas de cada módulo (`modulos/*/src/web/api.ts`) quedan fuera: si muestran el mismo doble aviso, va en una tarea por módulo.
