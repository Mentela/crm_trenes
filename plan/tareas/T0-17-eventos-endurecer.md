---
id: T0-17
titulo: Eventos: https obligatorio, SSRF y rutas reservadas verificadas
etapa: 0
modulo: plataforma/eventos
estado: hecha
depende: [T0-04]
requisitos: [REQ-PLA-004]
requiere_humano: false
---

## Objetivo

Cerrar las tres observaciones de la revisión de T0-04 antes de que T0-11 exponga el alta de suscripciones: las entregas externas van solo por https, el despachador no puede usarse para sondear la red interna y un dato marcado como reservado no puede salir por una errata en su ruta.

## Criterio de aceptación

- REQ-PLA-004: `crearSuscripcion` rechaza `http://` salvo con una opción explícita de desarrollo (`permitirHttp`), que en producción no se puede activar desde la configuración.
- REQ-PLA-004: al entregar, se resuelve el host y se rechazan direcciones privadas, loopback, link-local y de metadatos (169.254.169.254, fd00::/8, etc.); la verificación se hace en el momento del envío (no solo en el alta) para que el rebinding de DNS no la saltee. El motivo queda en el registro de la entrega sin exponer detalles de la red.
- REQ-PLA-004: `publicar()` rechaza con `evento-invalido` toda ruta reservada que no resuelva a una clave presente en `datos` (por ejemplo `victima.dnii`).
- Documentado junto a `verificarFirma`: el receptor descarta duplicados por `x-crm-entrega`/`x-crm-evento-id` (la firma acepta repeticiones durante 5 minutos).
- Tests que reproducen cada caso antes del arreglo.

## Fuentes

- Revisión adversarial de la PR #12 (comentarios en la PR).
- ADR 0003; técnico 9.2.3 (ciberseguridad «medidas razonables»).

## Notas

- Creada por la sesión principal el 2026-11-26 a partir de la revisión de T0-04.
- Plan (agente, 2026-11-26):
  1. `crearSuscripcion(db, entrada, { permitirHttp })`: sin la opción solo acepta `https:`; con `NODE_ENV=production` la opción se rechaza con un error de programación (no hay configuración que la active).
  2. Nuevo `destinos.ts` (puro): `direccionPermitida(ip)` con lista de bloqueo IPv4 (0/8, 10/8, 100.64/10, 127/8, 169.254/16, 172.16/12, 192.0.0/24, 192.0.2/24, 192.168/16, 198.18/15, 198.51.100/24, 203.0.113/24, 224/4, 240/4) e IPv6 solo global unicast `2000::/3` menos 2001::/23, 2001:db8::/32, 2002::/16 y 3fff::/20 (quedan afuera ::1, fc00::/7 con fd00::/8, fe80::/10, ff00::/8 y las IPv4 mapeadas).
  3. `entregar()` deja `fetch` y envía con `node:http(s)` usando un `lookup` propio: resuelve el host en cada intento, rechaza si alguna dirección está bloqueada y la conexión va a esa misma dirección (sin segunda resolución, así el rebinding de DNS no la saltea). IP literal: se valida antes de conectar. Destino bloqueado = entrega `fallida` sin reintento, con `ultimo_error` genérico (sin IP). Los demás errores de red se guardan como código (`ECONNREFUSED`, tiempo agotado), sin direcciones.
  4. Opciones de desarrollo del despachador `permitirHttp` y `permitirRedPrivada` (las usan los tests con el receptor en 127.0.0.1); en producción `crearDespachador` las rechaza. `resolver` inyectable para probar la resolución sin DNS real.
  5. `publicar()`: cada ruta reservada con formato válido tiene que resolver a una clave propia de los datos (ya normalizados a JSON); en una lista, en cada elemento (una lista vacía no tiene nada que sacar). Si no, `evento-invalido` en el campo `reservados`.
  6. Comentario junto a `verificarFirma`: el receptor descarta duplicados por `x-crm-entrega`/`x-crm-evento-id`.
  7. Tests primero (fallan contra el código actual); los existentes que usan el receptor HTTP local pasan las opciones de desarrollo.
- Hecho (agente, 2026-11-26):
  - Se siguió el plan tal cual. Los tests nuevos (fallaban antes del arreglo) están en `destinos.test.ts`, `publicar.test.ts` y el bloque «seguridad de las entregas externas» de `despachador.test.ts`; cubren loopback IPv4/IPv6, `localhost`, 0.0.0.0, 169.254.169.254, 10/8, 172.16/12, 192.168/16, 100.64/10, IPv4 mapeada, fd00::/8 y fe80::/10, el `resolver` llamado en cada intento (no en el alta), DNS con una dirección pública y otra privada, http guardado sin `permitirHttp`, producción con opciones de desarrollo, errata en rutas reservadas (`victima.dnii`, clave ausente en un elemento de lista, ruta que atraviesa un valor simple o un nulo).
  - Los tests existentes que entregan al receptor local (`http://127.0.0.1`) pasan ahora `{ permitirHttp: true }` al alta y `desarrollo` (`permitirHttp` + `permitirRedPrivada`) al despachador: no se aflojó ningún assert, cambió la API.
  - `OpcionesDeDespachador.fetch` se quitó (nadie lo usaba): la entrega va por `node:http(s)` para poder fijar la dirección verificada.
  - Un destino bloqueado queda `fallida` sin reintentos (es configuración o un intento de sondeo, no una falla transitoria). Un host que no resuelve sigue siendo transitorio.
  - Pendiente para otras tareas (fuera de este módulo): T0-11 debería pasar `permitirHttp` solo en desarrollo y mostrar el error de campo `url`; el worker (`apps/worker`) no pasa opciones de desarrollo, así que con `pnpm dev` las entregas a un receptor local no salen (si hace falta, una variable de entorno de desarrollo en el worker, que en producción `crearDespachador` igual rechaza). En redes solo IPv6 con DNS64 las direcciones `64:ff9b::/96` quedan bloqueadas.
  - Verificación: `pnpm verificar` en verde (lint, tipos, límites, trazabilidad, 489 tests con cobertura por archivo).
