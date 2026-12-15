---
id: T1-297
titulo: Archivos: el listado de anclas no se cuelga con marcadores que alternan, un bucket inexistente da error del almacén y el test del corte en marcha corta de verdad
etapa: 1
modulo: plataforma/archivos
estado: hecha
depende: [T1-287]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Seguimientos de la revisión de la PR #306 (T1-287, sesión de revisión del 2026-12-14, sobre `3b58b3d`). Son tres bajos del almacén de anclas, que acredita la integridad de la cadena de auditoría ante la CNRT (ADR 0021): por eso van a tarea y no a deuda.

## Criterio de aceptación

- **Paginación que siempre termina** (`plataforma/archivos/src/anclas.ts`, `listar`, líneas 243 a 252 en `tarea/T1-287`): hoy solo se compara el marcador nuevo con el anterior, así que un servidor o un proxy que **alterna** entre dos marcadores deja el bucle sin fin (y sin cota de memoria si quien llama no pasa `signal`). Se guarda un conjunto de los marcadores (`KeyMarker` + `VersionIdMarker`) ya vistos y se falla al repetir cualquiera, o se pone un tope de páginas con nombre y su porqué (con el tope de anclajes esperable de la concesión más 10 años). Test con REQ-PLA-003: un cliente falso que alterna dos marcadores corta con error en una cantidad acotada de pedidos.
- **Bucket inexistente no es «anclaje no encontrado»** (`leer`, líneas 263 a 266): hoy todo 404 se traduce a `no-encontrado`, incluido `NoSuchBucket`, que es un error de configuración. Solo `NoSuchKey` y `NoSuchVersion` (y el 405 de una marca de borrado) dan `no-encontrado`; `NoSuchBucket` y cualquier otro error del almacén salen como error del almacén (el que la verificación para terceros convierte en el 503 de anclajes no disponibles, ADR 0021, punto 3). Lo mismo en `listar` y `publicar` si hoy traducen el 404. Test contra MinIO con un bucket que no existe.
- **El test del corte de un pedido en marcha corta de verdad** (`anclas.test.ts`, líneas 413 a 419): hoy el `abort()` ocurre antes de cualquier E/S, así que repite el caso del plazo ya vencido. El test hace vencer el plazo con el pedido ya enviado (por ejemplo, un middleware del cliente que aborta en el paso `finalizeRequest` o después de mandar, o un cuerpo lento) y comprueba que se corta y que `publicar` no deja objeto. No se cambian los asserts del test actual: se agrega el nuevo y, si el actual queda redundante, se renombra para decir lo que prueba (plazo vencido antes de mandar).
- `plataforma/archivos/SPEC.md` se actualiza (tabla de errores). Ningún test existente se afloja. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #306 (T1-287), 2026-12-14, tres bajos; [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md), puntos 1, 3 y 5; REQ-PLA-003.
- `origin/tarea/T1-287` (`3b58b3d`): `plataforma/archivos/src/anclas.ts` y `anclas.test.ts`, líneas citadas.

## Notas

- Creada el 2026-12-14 por [T1-296](T1-296-plan-seguimientos-de-las-pr-305-a-308-y-el-intermitente-de-la-conciliacion-de-fotos.md).
- **Humana:** `plataforma/archivos` es zona marcada y depende de T1-287, humana. Si la #306 se integra con otras líneas, las citas se actualizan al tomarla.
- **Hecho el 2026-12-15** (plan: un cambio por criterio en `src/anclas.ts`, cada uno con su test primero en `src/anclas.test.ts`, contra MinIO salvo el cliente falso del listado):
  - `listar` guarda todos los pares `KeyMarker` + `VersionIdMarker` ya pedidos (como JSON, para que dos pares distintos nunca coincidan) y falla al repetir cualquiera, no solo el anterior. Se eligió el conjunto y no un tope de páginas: no hace falta inventar una cota de anclajes. Test: un cliente falso que alterna A, B, A corta con error al tercer pedido (antes llegaba al tope de 10 del test).
  - `leer` da `no-encontrado` solo con `NoSuchKey`, `NoSuchVersion` o el 405 de una marca de borrado. `NoSuchBucket`, en `leer`, `listar` y `publicar`, sale como un `Error` sin código que nombra el bucket y `ARCHIVOS_ANCLAS_S3_BUCKET` (el error de S3 en `cause`); cualquier otra falla sale tal cual. `listar` y `publicar` no traducían el 404, pero ahora envuelven igual el `NoSuchBucket`. Tests contra MinIO con un bucket que no existe y, para no aflojar lo de antes, `no-encontrado` con una clave y con una versión inexistentes. MinIO responde a `publicar` en un bucket inexistente con 400 `InvalidRequest` (mira el bloqueo antes que el bucket): el test exige que salga la falla de S3 sin código de dominio, no el nombre.
  - Test nuevo del corte en marcha: un middleware en el paso `deserialize` (después de firmar) reemplaza el cuerpo del PutObject por un flujo que manda la mitad y, con esa mitad ya en la conexión, vence el plazo; comprueba el `AbortError` y que no quedó objeto. Se comprobó que falla (se cuelga hasta el timeout) si `publicar` no le pasa `abortSignal` al SDK. El test anterior conserva sus asserts y se renombró a «plazo vencido antes de mandar el pedido».
  - `SPEC.md`: tabla de errores (bucket inexistente, otras fallas del almacén, marcadores que alternan).
  - Verificación: `pnpm verificar` en verde (454 archivos, 4810 tests). Sin pantallas, sin e2e.
  - Revisión: en esta sesión no hay herramienta para lanzar subagentes; se hizo la revisión con el rol de `revisor-codigo` en el mismo contexto (sin hallazgos críticos ni altos). Conviene que la persona que la aprueba la mire con ojos limpios.
