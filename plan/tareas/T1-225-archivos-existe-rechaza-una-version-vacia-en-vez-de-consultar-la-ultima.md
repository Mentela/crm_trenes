---
id: T1-225
titulo: Archivos: existe rechaza una versión vacía en vez de consultar la última versión del objeto
etapa: 1
modulo: plataforma/archivos
estado: hecha
depende: [T1-205]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Seguimiento bajo de la revisión de la PR #230 (T1-205, integrada en `30d3cd4`), sesión del 2026-12-02, decidido por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Versión vacía en el almacén»).

`cabeceraDelObjeto` (`plataforma/archivos/src/s3.ts`, línea 36) arma el `HeadObject` con `...(version ? { VersionId: version } : {})`. Con `version: ""` la condición es falsa y el pedido sale **sin** `VersionId`: consulta la última versión de la clave. Así `existe({ clave, version: "" })` del almacén de exportaciones (`src/exportaciones.ts`, línea 240) devuelve `true` si la clave tiene cualquier versión, aunque la versión pedida no sea ninguna. Desde T1-205 la misma función la usa `consultar` (`src/almacen.ts`, línea 170), que no pasa versión y no cambia.

Hoy ningún llamador pasa una versión vacía: la descarga de la exportación completa (`modulos/exportacion/src/aplicacion/descarga.ts`, línea 129) toma la versión del pedido, y la base la exige no vacía (`modulos/exportacion/db/migraciones/0002-pedidos.sql`, línea 51: `check (btrim(version) <> '')`). Es defensa en profundidad del puerto, no un error que se vea hoy.

## Criterio de aceptación

- `cabeceraDelObjeto` distingue «sin versión» de «versión vacía»: el `VersionId` va cuando `version !== undefined`, nunca por la veracidad del texto.
- **Opción conservadora (decidida, ver la fila de `plan/decisiones.md`):** una versión vacía o solo con espacios (la misma regla que el `check` de `0002-pedidos.sql`) se **rechaza** antes de llamar a S3, con un `ErrorDeDominio` 400 de código propio (por ejemplo `version-invalida`, junto a `clave-invalida` en `src/validacion.ts`), y no se trata como inexistente. Motivo: la JSDoc de `existe` (`src/exportaciones.ts`, líneas 54 a 59) dice que da `false` **solo** cuando S3 dice que la clave o la versión no existen; una versión vacía es un dato roto del llamador, y un `false` la haría pasar por una exportación borrada o vencida (410 `archivo-no-disponible` en la descarga de T1-149) en lugar de un error.
- La misma validación se aplica en las demás operaciones que reciben una versión, para que el contrato sea uno: `leer` y `urlFirmada` de `Almacen` (`src/almacen.ts`) y `urlFirmada`, `borrar` y `existe` de `AlmacenDeExportaciones` (`src/exportaciones.ts`). En `borrar` importa más que en ninguna: un `DeleteObject` sin `VersionId` deja una marca de borrado sobre la clave en lugar de borrar la versión (ADR 0015: el vencimiento y el borrado eliminan la versión). Si la tarea encuentra que alguna de esas operaciones ya rechaza el vacío por otra vía (por ejemplo, el SDK o S3 con un 400), lo deja probado igual y lo anota.
- La JSDoc de `existe` y la de `cabeceraDelObjeto` dicen que una versión vacía se rechaza.
- Tests contra MinIO, con REQ-PLA-011 en el título, en `src/exportaciones.test.ts` (`describe("existe")`): con una clave subida y `version: ""`, `existe` lanza `version-invalida` y no devuelve `true` (hoy devuelve `true`: el test falla antes del cambio); lo mismo con `"  "`. En `src/almacen.test.ts` y `src/exportaciones.test.ts`, un test por cada otra operación que recibe versión, con `""` y con `"  "`: `leer` y `urlFirmada` de `Almacen` (hoy `leer` con `""` manda `VersionId: ""` a S3), y `urlFirmada` y `borrar` de `AlmacenDeExportaciones`; no alcanza con probar solo `existe`. `consultar` sin versión sigue dando la última (los tests de T1-205 siguen igual). Los tests de T1-164, T1-195 y T1-205 siguen pasando sin aflojarse.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #230 (T1-205), sesión del 2026-12-02: hallazgo bajo.
- REQ-PLA-011; técnico 9.2.6; ADR 0002 y ADR 0015; AWS S3 `HeadObject` y `DeleteObject` con `VersionId`.
- Verificado contra `origin/desarrollo` (`8913201`): `plataforma/archivos/src/s3.ts` (`cabeceraDelObjeto`, línea 36), `src/exportaciones.ts` (JSDoc de `existe`, líneas 54 a 60; `urlFirmada`, línea 228; `borrar`, líneas 233 a 236; `existe`, líneas 240 a 243), `src/almacen.ts` (`leer`, línea 146; `urlFirmada`, línea 162; `consultar`, líneas 168 y 170), `modulos/exportacion/src/aplicacion/descarga.ts` (línea 129) y `modulos/exportacion/db/migraciones/0002-pedidos.sql` (línea 51).

## Notas

- Creada por T1-224 (2026-12-02). Humana: `plataforma/archivos` la integra siempre una persona (como T1-164, T1-195 y T1-205). Ninguna automática depende de ella.
- Depende de T1-205 (hecha) porque cambia `cabeceraDelObjeto`, que entró con ella.
- No cambia qué se sube, la retención ni `consultar`.
- Plan (T1-225, 2026-12-09): (1) tests rojos contra MinIO de las cinco operaciones con `""` y `"  "`; (2) `validarVersion` en `src/validacion.ts`, junto a `validarClave`; (3) llamarla en `cabeceraDelObjeto` (solo si `version !== undefined`) y `firmarUrl` de `src/s3.ts`, en `leer` de `src/almacen.ts` y en `borrar` de `src/exportaciones.ts`; (4) JSDoc.
- Hecho (2026-12-09): `validarVersion` lanza `ErrorDeDominio` 400 `version-invalida` con una versión vacía o solo con espacios en blanco (`trim()`, que incluye la regla `btrim(version) <> ''` de `0002-pedidos.sql` y además tabuladores y saltos de línea). `cabeceraDelObjeto` decide el `VersionId` por `version !== undefined` y valida antes de llamar a S3; `firmarUrl` valida, así lo cubren `urlFirmada` de los dos almacenes; `leer` (`Almacen`) y `borrar` (`AlmacenDeExportaciones`) validan antes de `GetObject`/`DeleteObject`; `existe` queda cubierta por `cabeceraDelObjeto`. `consultar` no pasa versión y no cambia. JSDoc de `existe`, `borrar`, `leer`, `urlFirmada`, `cabeceraDelObjeto` y `firmarUrl` actualizadas.
- Tests (REQ-PLA-011 en el título): `src/exportaciones.test.ts` (`existe`, `borrar` —verifica además que la clave conserva solo su versión, sin marca de borrado— y `urlFirmada`), `src/almacen.test.ts` (`leer` y `urlFirmada`), cada uno con `""` y `"  "`, y `src/validacion.test.ts` (`validarVersion`). Antes del cambio los diez de integración fallaban: con `""` ninguna operación lanzaba nada (ni el SDK ni MinIO rechazan la versión vacía por otra vía; `existe` devolvía `true`). Los tests de T1-164, T1-195 y T1-205 no se tocaron y pasan.
- REQ-PLA-011 sigue `en-curso`: esta tarea es defensa en profundidad del puerto, no completa la entrega de datos.
- Revisión: la sesión autónoma no tenía herramienta para lanzar subagentes revisores, así que la revisión del diff se hizo en la misma sesión contra esta spec; sin hallazgos críticos ni altos.
- Verificación: `pnpm verificar` en verde (419 archivos de test, 4208 tests).
