---
id: T1-309
titulo: Archivos: el listado de anclas tiene cota de páginas, publicar en un bucket inexistente se prueba con un cliente falso y subir acepta una señal por llamada que corta el pedido y sus reintentos
etapa: 1
modulo: plataforma/archivos
estado: lista
depende: [T1-297]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Seguimientos de la revisión de la PR #316 (T1-297, `origin/tarea/T1-297`, `264268c`) y de un ítem fuera de módulo de la revisión de la PR #314 (T1-252), sesión de revisión del 2026-12-15:

1. **Nit de la #316.** `listar` de `crearAlmacenDeAnclas` (`plataforma/archivos/src/anclas.ts`) corta si un marcador se repite (el conjunto `vistos`), pero no tiene cota de páginas: un servidor o un proxy que inventa marcadores **distintos** en cada página (con `IsTruncated: true`) deja el listado sin fin, y sin plazo si quien llama no pasó `signal`, juntando `encontradas` sin cota de memoria.
2. **Bajo de la #316.** El test «REQ-PLA-003: publicar en un bucket que no existe da error del almacén, no ancla-ya-publicada» corre contra MinIO, que rechaza los encabezados de bloqueo con 400 `InvalidRequest` antes de mirar el bucket: solo exige `httpStatusCode >= 400`. No distingue un 403 ni prueba la rama de `publicar` que envuelve un `NoSuchBucket` 404 de S3 (`errorDelBucket`).
3. **Fuera de módulo de la #314 (ítem c).** `crearClienteS3` (`src/almacen.ts`) arma el cliente con `maxAttempts: 3` y `requestTimeout: 30_000`, y `Almacen.subir` no recibe ninguna señal. `subirPdf` de bienes (T1-252) sube **dentro de los candados del reclamo** y deja de esperar a los 15 s (`PLAZO_DE_SUBIDA_MS`) con un `Promise.race`, pero la subida sigue sola: el `PutObject` en curso y hasta dos reintentos más del cliente, que pueden escribir el objeto en COMPLIANCE después de que el pedido respondió 504 y se auditó como subida sin confirmar. Bienes no lo puede cortar sin que el puerto acepte una señal.

**Decisión sobre `maxAttempts` (ítem c): va en `plataforma/archivos`, como señal por llamada en `subir`, y no como una opción para desactivar los reintentos.** Motivos: (a) desde `modulos/bienes` no hay forma de cortar la subida ni sus reintentos: `Almacen.subir` no recibe nada más que la entrada, así que «pasar un `AbortSignal` o un plazo» desde la tarea de bienes exige primero cambiar el puerto, que es de este paquete (un módulo por tarea); (b) en el SDK v3 `maxAttempts` es del cliente, no del comando: desactivar los reintentos por llamada obligaría a un segundo `S3Client` o a tocar la estrategia de reintentos, y aun con un solo intento el pedido seguiría colgado hasta el `requestTimeout` de 30 s, más que el plazo de 15 s de bienes; (c) el `abortSignal` de `send` corta el pedido en marcha **y** los reintentos pendientes (es lo que ya usa el almacén de anclas, `exigirPlazo` y `{ abortSignal: signal }`), así que con la señal el plazo de quien llama es el plazo real de la E/S, con reintentos dentro de él si hay tiempo. Los reintentos siguen siendo útiles fuera de los candados (fotos, actas del inventario), así que el valor del cliente no cambia. Que bienes pase la señal es [T1-311](T1-311-bienes-la-subida-del-pdf-de-la-constatacion-se-corta-con-su-plazo-sin-reintentos-del-cliente-s3.md).

## Criterio de aceptación

- **Cota de páginas (nit).** `listar` corta con error (el mismo tipo de error del almacén que el marcador repetido, sin código de dominio) al pasar un tope de páginas con nombre (por ejemplo `MAXIMO_DE_PAGINAS_DE_ANCLAS`), con un comentario que explique de dónde sale: el tope de anclajes esperable (uno por período fijo, de un día según `PERIODO_DE_ANCLAJE_MS` de T1-288, durante la concesión más 10 años; el valor se cita, `plataforma/archivos` no importa `@crm/auditoria`) dividido por las versiones por página, con margen. Si `versionesPorPagina` es menor, el tope se calcula con ese valor. Test con `REQ-PLA-003` en el título: un cliente falso que devuelve en cada página un marcador nuevo y distinto, sin `signal`, hace que `listar` rechace después de exactamente el tope de pedidos (con una opción para bajar el tope en el test, o con `versionesPorPagina` chico), y nunca lo pasa.
- **`NoSuchBucket` al publicar, con cliente falso (bajo).** Test con `REQ-PLA-003` en el título, con un `cliente` falso (`crearAlmacenDeAnclas(config, { cliente })`) cuyo `send` del `PutObjectCommand` rechaza con un error de nombre `NoSuchBucket` y `$metadata.httpStatusCode` 404: `publicar` lanza el error que nombra el bucket y `ARCHIVOS_ANCLAS_S3_BUCKET`, con `cause.name === "NoSuchBucket"`, y **no** `ancla-ya-publicada` ni un `ErrorDeDominio`. Otro con un `AccessDenied` 403: sale tal cual (sin envolver como bucket inexistente ni como `ancla-ya-publicada`). El test contra MinIO existente no se toca.
- **Señal por llamada en `subir` (ítem c).** `Almacen.subir` (y `AlmacenS3`) acepta un segundo parámetro opcional `{ signal?: AbortSignal }` que va como `abortSignal` a cada `send` de la subida; con la señal ya abortada no manda nada. El parámetro es opcional: los dobles de `Almacen` de los módulos siguen compilando sin cambios. El JSDoc y `plataforma/archivos/SPEC.md` dicen que abortar corta el pedido en curso y los reintentos del cliente, y que el objeto puede haber quedado escrito igual si el `PutObject` ya llegó al servidor (quien llama lo trata como subida sin confirmar). Tests con `REQ-PLA-003` en el título: con la señal abortada antes, `subir` lanza sin mandar ningún pedido y no deja objeto (contra MinIO); con un cliente que cuenta los intentos del SDK y responde un error reintentable (por ejemplo, un `requestHandler` propio que responde 503 y cuenta cada `handle`, para que actúe la estrategia de reintentos real), abortar después del primer intento deja **un solo** intento y `subir` rechaza con el aborto; sin señal, el mismo cliente hace los `maxAttempts` intentos de siempre.
- `plataforma/archivos/SPEC.md` se actualiza (tope de páginas, errores de `publicar`, señal de `subir`). Ningún test existente se afloja. `pnpm verificar` pasa.

## Fuentes

- Mensaje de la sesión de revisión del 2026-12-15 sobre las PR #314 a #316 (ítems c, g y h; «Revisión de la sesión de revisión»: el h se concreta con un cliente falso) y revisión independiente de la #316.
- [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md), puntos 1 y 3; ADR 0015 (COMPLIANCE, sin borrado); REQ-PLA-003.
- `origin/tarea/T1-297` (`264268c`): `plataforma/archivos/src/anclas.ts` (`crearAlmacenDeAnclas`, `listar` y su conjunto `vistos`, `publicar`, `errorDelBucket`) y `src/anclas.test.ts` (el test citado por su título; los de «operaciones de S3» con cliente falso). `origin/desarrollo` (`05e0220`): `plataforma/archivos/src/almacen.ts` (`crearClienteS3` con `maxAttempts: 3`; `Almacen.subir`). `origin/tarea/T1-252` (`17cac1c`): `modulos/bienes/src/aplicacion/evidencias.ts` (`subirPdf` con `Promise.race` y `PLAZO_DE_SUBIDA_MS`).

## Notas

- Creada el 2026-12-15 por [T1-306](T1-306-plan-seguimientos-de-las-pr-314-a-316.md).
- **Humana:** `plataforma/archivos` es zona marcada y depende de T1-297, humana. Depende de T1-297 porque corrige `anclas.ts` y `anclas.test.ts` tal como quedan con la #316.
- El cambio del puerto `subir` no depende de la #316, pero va en la misma tarea por la regla de un módulo por tarea; si se prefiere destrabar antes [T1-311](T1-311-bienes-la-subida-del-pdf-de-la-constatacion-se-corta-con-su-plazo-sin-reintentos-del-cliente-s3.md), se puede tomar esta parte sola en una tarea aparte de `plataforma/archivos`.
