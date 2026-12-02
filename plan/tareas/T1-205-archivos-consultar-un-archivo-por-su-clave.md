---
id: T1-205
titulo: Archivos: el almacén consulta por su clave si un archivo llegó, con su versión y su huella
etapa: 1
modulo: plataforma/archivos
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

La conciliación de las fotos `pendiente` de bienes (T1-206) tiene que saber si el archivo de una intención llegó al almacén. La intención guarda la clave pero no la versión (la versión la da `subir` y se pierde si la respuesta no llega), y el puerto `Almacen` (`plataforma/archivos/src/almacen.ts`) solo lee una versión exacta (`leer` y `urlFirmada` piden `{ clave, version }`). T1-135 dejó dicho que «un archivo que haya llegado al almacén se encuentra por su clave»: falta con qué.

## Criterio de aceptación

- `Almacen` suma `consultar?(clave: string): Promise<{ clave: string; version: string; huella: string; tipo: string; tamano: number } | null>`: un `HeadObject` de la clave sin `VersionId`, con la misma validación de clave que `subir` y `leer` (`validarClaveComun`). La huella sale del metadato que guarda `subir` (`META_HUELLA`, `sha256`). Como `subir` escribe con `IfNoneMatch: "*"`, cada clave tiene a lo sumo una versión.
- Devuelve `null` si S3 dice que la clave no existe (404, `NoSuchKey`) y propaga cualquier otro error (permiso, red, bucket inexistente), como `existe` de `src/exportaciones.ts` (T1-164 y T1-195): un problema del almacén no se confunde con un archivo que no llegó.
- Un objeto sin el metadato de la huella (no lo subió `subir`) es un error, no un archivo válido.
- `consultar` es miembro **opcional** de `Almacen` (`consultar?`; revisión de la PR #220): los dobles literales de `Almacen` que ya existen (por ejemplo, el de `modulos/bienes/src/http/observaciones.test.ts`) siguen compilando sin tocarlos, y esta tarea no toca nada fuera de `plataforma/archivos`. `crearAlmacen` siempre lo implementa; quien lo necesita (la conciliación de T1-206) exige que esté al armarse.
- Tests contra MinIO en `src/almacen.test.ts`: un archivo recién subido se encuentra con su versión, su huella (la misma que devolvió `subir`), su tipo y su tamaño; una clave nunca subida da `null`; un error de credenciales se propaga; una clave inválida se rechaza como en `subir`.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #213 (T1-135), sesión del 2026-12-02: conciliación de las fotos pendientes.
- ADR 0002 (almacén con bloqueo COMPLIANCE); técnico 17.2.2 y anexo IV 7 (citados en `src/almacen.ts`); AWS S3 `HeadObject`.
- Verificado contra `origin/desarrollo` (`231e04c`): `plataforma/archivos/src/almacen.ts` (`Almacen`, `subir` con `IfNoneMatch: "*"` y metadato `sha256`) y `src/exportaciones.ts` (`existe`).

## Notas

- Creada por T1-203 (2026-12-02). Humana: `plataforma/archivos` la integra siempre una persona (como T1-164 y T1-195).
- Solo lee: no cambia qué se sube ni la retención.
- **Orden con T1-204:** son independientes y se integran en cualquier orden: con `consultar` opcional, ningún doble de `Almacen` deja de compilar.
- T1-206 depende de esta tarea: exige `consultar` al armar su tarea programada (falla de configuración si el almacén no lo trae).

### Lo hecho (2026-12-02, agente)

1. Tests primero en `plataforma/archivos/src/almacen.test.ts` (`describe("consultar")`, contra MinIO): recién subido (versión, huella igual a la de `subir`, tipo y tamaño), clave nunca subida → `null`, objeto sin el metadato `sha256` → error `archivo-sin-huella` (500), credenciales inválidas → el 403 de S3 se propaga, bucket inexistente → error que lo nombra (no `null`), clave inválida → `clave-invalida`.
2. `Almacen.consultar?(clave)` opcional; `crearAlmacen` devuelve `AlmacenS3` (`Almacen` con `consultar` obligatorio), así quien arma el almacén real no necesita `?.` y los dobles literales de `Almacen` siguen compilando sin tocarlos. Tipo nuevo `ArchivoConsultado`.
3. La lógica de «404 es no existe, pero confirmá que el bucket existe» de `existe` (exportaciones) pasó a `cabeceraDelObjeto` en `src/s3.ts`; `existe` y `consultar` la comparten (los tests de `existe` siguen iguales y en verde).
4. La huella devuelta es la del metadato que registró `subir` (se exige SHA-256 hexadecimal); no se recalcula: para verificar el contenido está `leer`.

Límites conocidos (para T1-206; no se resolvieron acá porque el criterio pide un `HeadObject` sin versión):

- Si alguien agrega una marca de borrado sobre la clave (un `DeleteObject` sin `VersionId` se acepta aun con COMPLIANCE), `HeadObject` da 404 y `consultar` devuelve `null` aunque la versión bloqueada siga en el bucket.
- Una escritura directa en S3 sobre la clave, salteando `subir`, deja otra versión encima: sin metadato, `consultar` falla con `archivo-sin-huella`; con un metadato falso, devuelve esa versión. `leer` con la versión devuelta detecta el contenido que no coincide con la huella.
- La revisión de `delta4c-dev:revision` la hizo el propio agente con el rol de `revisor-codigo`: en esta sesión no había herramienta para lanzar subagentes.
