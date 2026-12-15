---
id: T1-305
titulo: Archivos: SPEC.md y el JSDoc de retencionMinimaDesde dicen que quien concilia compara con una tolerancia con nombre, no por igualdad estricta
etapa: 1
modulo: plataforma/archivos
estado: hecha
depende: [T1-283]
requisitos: [REQ-PLA-008]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión independiente de la PR #311 ([T1-283](T1-283-archivos-la-consulta-expone-la-retencion-y-el-tipo-del-objeto.md), integrada en `desarrollo` como `13be20a`), hallazgo bajo. La parte de `modulos/bienes` es [T1-285](T1-285-bienes-la-conciliacion-de-fotos-exige-retencion-compliance-y-el-tipo-de-la-intencion.md), que compara `bloqueadoHasta >= retencionMinimaDesde(modificadoEn) - TOLERANCIA_DE_LA_RETENCION_MS`.

`plataforma/archivos/SPEC.md` (párrafo de `retencionMinimaDesde(desde)`, debajo de la tabla de la consulta) y los JSDoc de `bloqueadoHasta` y `modificadoEn` de `ArchivoConsultado` y de `AlmacenS3.retencionMinimaDesde` (`plataforma/archivos/src/almacen.ts`) dicen que quien concilia exige `bloqueadoHasta >= retencionMinimaDesde(modificadoEn)`, sin tolerancia. Así comparada, una subida legítima que termina en un segundo posterior al que `subir` redondeó (la duración de la subida y el desfase entre el reloj de `subir` y el de S3) daría un falso rechazo. El contrato tiene que decir que la comparación lleva una tolerancia con nombre y por qué.

## Criterio de aceptación

- `plataforma/archivos/SPEC.md` y los JSDoc citados dicen: `retencionMinimaDesde(modificadoEn)` es la retención que `subir` habría puesto si la subida hubiera terminado en `modificadoEn`; `subir` calcula `bloqueadoHasta` con su reloj **antes** del `PutObject` y S3 fija `LastModified` al terminar, así que quien concilia compara con una **tolerancia con nombre, suya** (por ejemplo `TOLERANCIA_DE_LA_RETENCION_MS` de `modulos/bienes`, T1-285) que cubra la duración de la subida con sus reintentos y el desfase de relojes, despreciable frente a la retención. `@crm/archivos` no fija ni exporta la tolerancia: es una decisión de quien concilia.
- Nada cambia en el código ni en los tests (solo comentarios y `SPEC.md`). Si al hacerlo aparece un comportamiento que no coincide con la documentación, la tarea lo anota y no lo cambia.
- `pnpm verificar` pasa.

## Fuentes

- Revisión independiente de la PR #311 (T1-283), sesión del 2026-12-15, hallazgo bajo.
- REQ-PLA-008; ADR 0002.
- `origin/desarrollo` (`13be20a`): `plataforma/archivos/SPEC.md` (párrafo de `retencionMinimaDesde`) y `src/almacen.ts` (`ArchivoConsultado`, `AlmacenS3.retencionMinimaDesde`, `subir`).

## Notas

- Creada el 2026-12-15 por [T1-301](T1-301-plan-seguimientos-de-las-pr-309-a-312-y-enmienda-del-adr-0020.md). Va aparte de T1-285 por la regla de un solo módulo por tarea.
- **Humana:** `plataforma/archivos` es zona marcada, y depende de T1-283, humana.
- No depende de T1-285 ni T1-285 de esta: la documentación describe lo que tiene que hacer quien concilia, y vale antes y después de T1-285.
- 2026-12-15, implementación (agente autónomo): solo documentación. `plataforma/archivos/SPEC.md` (párrafo de `retencionMinimaDesde`) y los JSDoc de `ArchivoConsultado.bloqueadoHasta`, `ArchivoConsultado.modificadoEn` y `AlmacenS3.retencionMinimaDesde` en `src/almacen.ts` ahora dicen que `retencionMinimaDesde(modificadoEn)` es la retención que `subir` habría puesto si la subida hubiera terminado en `modificadoEn`, que `subir` calcula `bloqueadoHasta` antes del `PutObject` y S3 fija `LastModified` al terminar, y que quien concilia compara con una tolerancia con nombre, suya (ej. `TOLERANCIA_DE_LA_RETENCION_MS` de `modulos/bienes`, T1-285); `@crm/archivos` no la fija ni la exporta. Sin cambios de código ni de tests; REQ-PLA-008 ya estaba en `hecho`. Al revisar `subir` no apareció comportamiento distinto de lo documentado: con relojes alineados y una subida que termina en el mismo segundo, `retencionMinimaDesde(LastModified truncado)` nunca supera a `bloqueadoHasta`; solo cruzar de segundo o el desfase de relojes lo hacen. `pnpm verificar` en verde (457 archivos, 4893 tests). Diff de menos de 40 líneas: sin revisión formal.
