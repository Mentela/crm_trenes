---
id: T1-214
titulo: Web: e2e del botón «Ver datos reservados» del detalle del suceso a 375 y 1280 px
etapa: 1
modulo: apps/web
estado: hecha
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
- Plan (2026-12-09, modo autónomo): 1) la API de prueba de sucesos atiende la lectura de T1-87 y deja cargar sucesos y sus datos reservados desde el test; 2) el OIDC de prueba suma un usuario con el rol; 3) dos tests en `sucesos.spec.ts` (con y sin el rol), que corren a 375 y 1280 px por los proyectos de `playwright.config.ts`.
- Hecho:
  - `apps/web/e2e/api-sucesos-falsa.ts`: `POST /sucesos/:id/datos-reservados/lecturas` en el orden de la real (403 `prohibido` sin `datos_reservados` en el token, como el `onRequest` del plugin de identidad; 400 sin `motivo` texto; 404 sin el suceso; 422 `motivo-obligatorio` vacío o de más de 500), con la forma de `esquemasDeDatosReservados.ts` (personas, documentos con versiones y pedidos con descargo, huellas SHA-256) y `cache-control: no-store`. Las cantidades del panel (`/personas/cantidad`, `/pedidos-de-informe/cantidad`) salen ahora de esos datos, con la regla de `contarPersonas`. Métodos nuevos para el test: `cargarSuceso` (pasa por el mismo esquema y la regla de los once que el alta; refactor de `registrar` a `crear`) y `reservar`; `lecturas` guarda lo que la real audita (suceso y motivo). `escrituras` no cuenta las lecturas, que no cambian datos.
  - `apps/web/e2e/oidc-falso.ts`: usuario `proteccion-de-datos`, el `concesionario` del realm más el rol `datos_reservados` (el realm de desarrollo no se lo asigna a nadie y está en `plataforma/identidad`, fuera del alcance). `concesionario` queda como el usuario sin el rol. El refresco acepta nombres con guion.
  - `apps/web/e2e/sucesos.spec.ts`: «REQ-SUC-024: con el rol…» recorre botón → motivo vacío (`aria-invalid`, error en la descripción accesible, foco en el campo, ninguna lectura) → lectura (motivo enviado, respuesta `no-store`, foco en el título, personas, denuncia con su corrección y pedido con descargo) → ocultar (desaparece, foco al botón) → paso a otro suceso sin volver a montar la página (`history.go(-2)` del primero al segundo dentro de la aplicación): no queda nada del anterior y lo que se lee es solo lo del segundo. axe y sin scroll horizontal en cada estado en tema oscuro y claro (preferencia «Sistema» y `emulateMedia`, sin recargar, porque lo leído vive en el estado). «REQ-SUC-024: sin el rol…» comprueba que el panel cuenta pero no ofrece el botón, axe en los dos temas, y que la API de prueba rechaza la lectura con 403.
  - Datos sintéticos («Persona Sintética A/B/C», documentos 00.000.00x, domicilios inventados).
- REQ-SUC-024 ya estaba en `Estado: hecho` (T1-87): no se cambió.
- Revisión: esta sesión no tenía herramienta para lanzar subagentes; se hizo leyendo los roles de `revisor-codigo`, `revisor-seguridad` y `revisor-ui` sobre el diff. Sin hallazgos críticos ni altos. No se pudo probar a mano que el test falla sin la `key` del detalle (cambiar el módulo de sucesos, aunque fuera de manera temporal, quedó denegado en la sesión).
- Revisión de la PR #243 (hallazgo medio): el paso 6 del journey «con el rol…» NO protege la `key={ruta}` de `<LecturaReservada>` en `DetalleDelSuceso.tsx`; se probó sacando la key y el test pasa igual. Ese paso cubre lo que ve la persona al pasar a otro suceso dentro de la aplicación (no queda lo leído del anterior y lo que se lee es solo lo del nuevo), no la key. La key la cubre una tarea del módulo sucesos con un test de componentes que hace `rerender` del detalle con otra ruta en `DetalleDelSuceso.test.tsx`. Se corrigió el comentario del paso 6 en ese sentido, sin cambiar asserts ni lógica.
