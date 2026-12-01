---
id: T1-138
titulo: Web: ante el rol reservado no habilitado queda una sola alerta, la de asignación de roles
etapa: 1
modulo: apps/web
estado: hecha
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

### Plan (2026-12-01)

1. Test de componente que monta la web entera (rutas y shell, un router en memoria por test) con la API respondiendo el 403: una sola alerta, la de «Asignación de roles»; con otro 403, los avisos de siempre.
2. `api.ts` distingue ese 403 con `ErrorDeRolNoHabilitado` (subclase de `ErrorDeApi` 403, en `src/logica/errores.ts`), usando `esRolReservadoNoHabilitado` de `@crm/ui`.
3. Panorama: con ese error no muestra «Sin conexión con el servidor» (la API respondió): queda «En línea» con la hora de la respuesta.
4. Selector de alcance: con ese error no pasa catálogo (`rolNoHabilitadoEnLaConsulta`), así que no hay «No se pudieron cargar los ramales. Tu rol no permite…» ni «Reintentar»; «Todos los ramales» queda deshabilitado con «Los ramales se eligen cuando corrijan tu asignación de roles.». Como no hay «Reintentar», cuando la franja deja de regir (el token trae otros roles) los ramales se vuelven a pedir solos.
5. e2e en `e2e/rol-no-habilitado.spec.ts` a 375 y 1280 px con axe.

### Hecho

- `src/logica/errores.ts` (nuevo), `src/api.ts`, `src/logica/ramales.ts`, `src/shell/ramales.tsx`, `src/shell/SelectorDeAlcance.tsx`, `src/paginas/Panorama.tsx`.
- Tests: `src/sesion/unaSolaAlerta.test.tsx` (shell entera con el 403, otro 403, y la vuelta a pedir los ramales al corregir la asignación), `src/api.test.ts`, `src/logica/ramales.test.ts`, `e2e/rol-no-habilitado.spec.ts`. El 401 sigue con «Tu sesión venció…» (`ramales.test.ts`).
- Ningún test existente se tocó. La tarea no tiene requisitos propios (`requisitos: []`).
- Verificación: `pnpm verificar` en verde (387 archivos, 3764 tests); `pnpm --filter @crm/web e2e` 148 pasaron.
