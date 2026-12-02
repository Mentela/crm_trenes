---
id: T1-214
titulo: Web: e2e del botón «Ver datos reservados» del detalle del suceso a 375 y 1280 px
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-87]
requisitos: [REQ-SUC-024]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #219 (T1-87), sesión del 2026-12-02. T1-87 suma en el detalle del suceso el botón «Ver datos reservados» (`modulos/sucesos/src/web/LecturaReservada.tsx`), que solo ve quien tiene el rol `datos_reservados`, pide el motivo y muestra lo leído sin guardarlo en la caché del cliente (`POST /sucesos/:id/datos-reservados/lecturas`, `cache: "no-store"`). Lo cubren tests de componentes con jsdom, pero no un journey en el navegador: las notas de T1-87 lo dejan para `apps/web`, que esa tarea no podía tocar.

## Criterio de aceptación

- La API de prueba de sucesos (`apps/web/e2e/api-sucesos-falsa.ts`) responde la ruta de lectura de T1-87 con la forma de la real (personas, documentos reservados y pedidos con sus descargos, `cache-control: no-store`): 403 sin el rol `datos_reservados` en el token (`rolesDe`), 422 sin motivo. Datos sintéticos, sin nombres de personas reales.
- El proveedor OIDC de prueba (`apps/web/e2e/oidc-falso.ts`) tiene un usuario con el rol `datos_reservados` y otro sin él.
- Un journey en `apps/web/e2e/sucesos.spec.ts`, a 375 y a 1280 px: con el rol, el botón está, pide el motivo (sin motivo, el error se anuncia en el campo), muestra los datos y al ocultarlos desaparecen; sin el rol, el botón no está. Al pasar a otro suceso, lo leído del anterior no aparece (revisión de la PR #219). axe sin violaciones en cada estado, en los dos temas.
- `pnpm --filter @crm/web e2e` pasa. Ningún test existente se afloja.

## Fuentes

- Revisión de la PR #219 (T1-87), sesión del 2026-12-02.
- REQ-SUC-024 (y REQ-SUC-007); Ley 25.326; WCAG 2.2 AA; estándar de UI y de e2e de delta4c-dev.
- Verificado: en `origin/desarrollo` (`91b15b7`) `apps/web/e2e/sucesos.spec.ts`, `api-sucesos-falsa.ts` (`rolesDe`) y `oidc-falso.ts`; en `origin/tarea/T1-87` (`481e590`) `modulos/sucesos/src/web/LecturaReservada.tsx`, `src/http/datosReservados.ts` y las notas de la tarea.

## Notas

- Creada por T1-209 (2026-12-02). Humana: depende de T1-87 (humana, PR #219 abierta; ADR 0012) y prueba la pantalla de datos personales reservados.
