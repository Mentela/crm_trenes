---
id: T1-297
titulo: Archivos: el listado de anclas no se cuelga con marcadores que alternan, un bucket inexistente da error del almacén y el test del corte en marcha corta de verdad
etapa: 1
modulo: plataforma/archivos
estado: lista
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
