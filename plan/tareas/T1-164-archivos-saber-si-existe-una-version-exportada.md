---
id: T1-164
titulo: Archivos: el almacén de exportaciones dice si una versión exportada todavía existe
etapa: 1
modulo: plataforma/archivos
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

La descarga de la exportación (T1-149) tiene que distinguir un archivo vencido de uno que falta antes de vencer (410 `archivo-no-disponible`). El almacén de exportaciones de T1-125 (`plataforma/archivos/src/exportaciones.ts`) solo sube, firma y borra: una URL firmada se genera aunque la versión ya no exista.

## Criterio de aceptación

- `AlmacenDeExportaciones` suma `existe(referencia: { clave: string; version: string }): Promise<boolean>`: un `HeadObject` de la versión exacta (con `VersionId`), con la misma validación de clave del prefijo `exportaciones/` que `urlFirmada` y `borrar`. Devuelve `false` si S3 responde que la clave o la versión no existen (404, `NoSuchKey`, `NoSuchVersion`) y propaga cualquier otro error (permiso, red), así un problema del almacén no se confunde con un archivo borrado.
- Tests contra MinIO: una versión recién subida existe; después de `borrar` no existe; una versión inventada de una clave existente no existe; una clave fuera de `exportaciones/` se rechaza como en `urlFirmada`.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #175 (T1-157), 2026-12-01; T1-149.
- [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); AWS S3 `HeadObject` con `VersionId`.

## Notas

- Creada por T1-158 (2026-12-01). T1-61 depende de esta tarea para pasar `existe` al puerto del módulo de exportación.
- Plan (2026-12-01): tests de `existe` contra MinIO en `plataforma/archivos/src/exportaciones.test.ts` (subida existe; borrada no; versión inventada no; clave nunca subida no; 403 por credenciales se propaga; clave fuera de `exportaciones/` se rechaza con `clave-de-otro-almacen`), después `existe` en `exportaciones.ts` con `HeadObject` + `VersionId`.
- Hecho: `AlmacenDeExportaciones.existe` devuelve `false` ante 404 o `NotFound`/`NoSuchKey`/`NoSuchVersion` y propaga todo lo demás. La versión inventada en el test es un UUID (el formato de MinIO) para que la respuesta sea «no existe» y no «id mal formado» (400, que se propaga).
- Borde: entre el vencimiento por ciclo de vida (marca de borrado encima) y la eliminación de la versión anterior al día siguiente, `existe` con el `VersionId` original da `true`, y la versión sigue descargable por esa URL firmada. T1-149 decide «vencida» por la fecha registrada, no por esto.
- REQ-PLA-011 sigue `en-curso`: esta tarea no cierra la exportación completa.
- Verificación: `pnpm verificar` en verde (379 archivos, 3649 tests).
- Revisión: hecha en la misma sesión con el rol `revisor-codigo` (la sesión no tenía herramienta de subagentes); sin problemas.
