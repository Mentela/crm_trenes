---
id: T0-37
titulo: Web: cierre de sesión honesto y defensas del login
etapa: 0
modulo: apps/web
estado: hecha
depende: [T0-13]
requisitos: [REQ-PLA-006]
requiere_humano: false
---

## Objetivo

Cerrar las observaciones de la revisión adversarial de T0-13 (PR #23): que la web no diga «Cerraste la sesión» cuando el acceso único de Keycloak sigue abierto, y sumar las defensas en profundidad que quedaron como bajas.

## Criterio de aceptación

- REQ-PLA-006: si `signoutRedirect` falla y solo se borra la sesión local, la pantalla de acceso muestra otro motivo (`cierre-incompleto`) con un aviso de alerta («No pudimos cerrar la sesión en el acceso único: reintentá o cerrá el navegador») y un botón para reintentar. Nunca el mensaje de salida exitosa (test).
- `rutaDeRetorno` nunca devuelve una ruta relativa al protocolo: casos `/..//otro.example/x`, `/.//otro.example`, `/%2e%2e//otro.example` y `/\otro.example` devuelven «/» (test).
- El cliente HTTP adjunta `Authorization: Bearer` solo a rutas del mismo origen bajo `/api/`; con una URL absoluta de otro origen no manda el token (test).
- `signinRedirect` lleva `nonce` (o queda escrita en las notas la decisión de usar solo PKCE, con el motivo).
- El botón de salir no queda ocupado al volver con «atrás» desde Keycloak (bfcache): mismo efecto `pageshow` que ya usa la pantalla de acceso, sacado a un hook compartido (test).
- El aviso de la pantalla de acceso se anuncia en lectores de pantalla aunque exista desde la carga (enfocado al montar o región `aria-live` que se llena después).
- El pie de la pantalla de acceso no muestra texto de desarrollo («en construcción, etapa 0») fuera del modo desarrollo.

## Fuentes

- Revisión adversarial de la PR #23 (observación media sobre `apps/web/src/sesion/sesion.ts` y bajas sobre `retorno.ts`, `api.ts`, `Shell.tsx`, `Acceso.tsx`).

## Notas

- Creada por la sesión principal el 2026-11-26 a partir de la revisión de T0-13.
- Si para cuando se tome ya está el marco nuevo (T0-32/T0-35), el arreglo del botón de salir va en el menú de cuenta en lugar de la banda vieja. Las áreas táctiles de 44 px las cubre T0-19.

### Plan (agente, 2026-11-26)

1. `sesion/sesion.ts`: `MotivoDeAcceso` suma `cierre-incompleto`. `salir()` recuerda en memoria el `id_token` como pista si `signoutRedirect` falla (borra igual la sesión local) y el reintento se la pasa a Keycloak (`id_token_hint`), para que el acceso único no pida confirmación. `ingresar()` manda un `nonce` aleatorio (32 bytes, base64url) que oidc-client-ts guarda en el estado y compara con el del ID token.
2. `shell/Lateral.tsx`: si el cierre quedó solo en el navegador, va a `/acceso?motivo=cierre-incompleto` (nunca a `salida`). `rutas.tsx` acepta el motivo y le pasa a la pantalla `alReintentarCierre`.
3. `paginas/Acceso.tsx`: aviso de alerta «No pudimos cerrar la sesión en el acceso único» con «Reintentar el cierre»; si el reintento vuelve a fallar, lo dice. El aviso del motivo recibe el foco al montar (`tabIndex=-1`), así el lector de pantalla lo lee aunque exista desde la carga. El pie usa `textoDelPie(import.meta.env.DEV)` (`logica/pie.ts`): fuera de desarrollo, solo «CRM ferroviario».
4. `componentes/useVueltaDeCache.ts`: el efecto `pageshow` (página restaurada de la bfcache) que usaba el acceso, compartido con «Cerrar sesión» del menú de cuenta.
5. `sesion/retorno.ts`: una ruta cuyo camino normalizado empieza con `//` vuelve al panorama (`/..//otro`, `/.//otro`, `/%2e%2e//otro`).
6. `api.ts`: el Bearer solo va a rutas del mismo origen bajo `/api/` (se resuelve la URL contra el origen de la página); a otro origen no va ni se intenta renovar ante su 401.
7. Tests primero (vitest y e2e del journey de cierre incompleto a 375 y 1280 px).

### Hecho (agente, 2026-11-26)

- Cierre honesto (REQ-PLA-006): si `signoutRedirect` falla, `Sesion.salir()` borra la sesión local, guarda el ID token solo en memoria y el menú de cuenta va a `/acceso?motivo=cierre-incompleto`. La pantalla muestra el aviso de alerta «No pudimos cerrar la sesión en el acceso único» («Reintentá o cerrá el navegador…») y el botón «Reintentar el cierre», que vuelve a Keycloak con el ID token como `id_token_hint` (sin pista, oidc-client-ts manda `client_id` y Keycloak pide confirmación). Si el reintento falla, lo dice («Seguimos sin poder cerrar la sesión…»). «Cerraste la sesión» sale solo cuando Keycloak devuelve a `motivo=salida`.
- `rutaDeRetorno`: rechaza el camino normalizado que empieza con `//` (`/..//otro.example/x`, `/.//otro.example`, `/%2e%2e//otro.example`; `/\otro.example` ya lo rechazaba el control de origen).
- Cliente HTTP: `esRutaDeLaApi` (mismo origen que la página y camino normalizado bajo `/api/`) decide si va el Bearer; a otro origen no va, y su 401 no dispara renovación ni vencimiento.
- `nonce`: `ingresar()` manda 32 bytes aleatorios en base64url; oidc-client-ts lo guarda en el estado y rechaza el ID token que no lo traiga. Se decidió nonce además de PKCE (no solo PKCE) porque la librería ya lo valida y no cuesta nada. El e2e verifica que el pedido lo lleva y que el ingreso pasa la comparación.
- `componentes/useVueltaDeCache.ts`: el efecto `pageshow` compartido por la pantalla de acceso y «Cerrar sesión» del menú de cuenta (T0-35 ya había reemplazado la banda vieja).
- El aviso del motivo recibe el foco al montar (`tabIndex=-1`, sin anillo: no es un control); los avisos que aparecen después (fallos) se anuncian por su rol.
- Pie: `textoDelPie(import.meta.env.DEV)` en el acceso y, por coherencia, en el pie del marco con sesión.
- Test ajustado sin aflojar: «ingresar manda a Keycloak con PKCE…» de `sesion.test.ts` comparaba los argumentos exactos de `signinRedirect`; ahora el pedido lleva también el nonce y el test lo exige (`nonce` de 43 caracteres base64url), además de la ruta del estado.
- Revisión: hecha en el mismo contexto (este agente no tiene la herramienta para lanzar los revisores en subagentes); sin hallazgos críticos ni altos.
- Verificación: `pnpm verificar` en verde (81 archivos, 731 tests; la primera corrida falló en `plataforma/archivos/src/almacen.test.ts` por el MinIO compartido con otros agentes, pasó solo y en la segunda corrida completa) y `pnpm --filter @crm/web e2e` en verde (102 tests, 375 y 1280 px).
