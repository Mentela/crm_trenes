---
id: T0-18
titulo: Archivos: probar de verdad que un rechazo no escribe en S3
etapa: 0
modulo: plataforma/archivos
estado: hecha
depende: [T0-08]
requisitos: [REQ-PLA-008]
requiere_humano: true
---

## Objetivo

El test «REQ-PLA-008: rechaza tipos no permitidos y tamaños sobre el límite sin escribir en S3» comprueba la ausencia leyendo la versión `"null"`, que en un bucket versionado da 404 aunque el objeto exista con otra versión. Tiene que probar lo que dice su título.

## Criterio de aceptación

- REQ-PLA-008: el test lista las versiones de la clave (`ListObjectVersions`) y exige que no haya ninguna después de un rechazo por tipo y por tamaño.
- El test falla si se elimina la validación previa a la escritura (comprobado una vez a mano y anotado en Notas).
- Los demás tests de `plataforma/archivos` siguen en verde sin cambios en sus asserts.

## Fuentes

- Revisión adversarial de la PR #4.
- `plataforma/archivos/src/almacen.test.ts`.

## Notas

- Creada por la sesión principal el 2026-11-26 a partir de la revisión de T0-08.
- Plan (variante autónoma, cambio chico, solo test): (1) helper `versionesDe(clave)` en `almacen.test.ts` que llama a `ListObjectVersions` con `Prefix` = clave y se queda con versiones y marcas de borrado de esa clave exacta; (2) el test exige `[]` para `virus.exe` (rechazo por tipo) y `grande.pdf` (rechazo por tamaño), en lugar de leer la versión `"null"`; (3) control positivo: un PDF aceptado aparece en la misma consulta con su versión, así la lista vacía no es vacua; (4) comprobación manual con mutantes; (5) `pnpm verificar`.
- Hecho el 2026-11-26: solo cambió el test «REQ-PLA-008: rechaza tipos no permitidos y tamaños sobre el límite sin escribir en S3» en `plataforma/archivos/src/almacen.test.ts`; `almacen.ts` y los asserts de los demás tests quedan igual.
- Comprobación manual (código restaurado después, contra el MinIO por corrida de `pruebas.ts`):
  - Mutante A, `validarArchivo` movida después del `PutObject` (la validación deja de ser previa a la escritura): el test nuevo falla con `expected [ Array(1) ] to deeply equal []`; el test viejo (lectura de la versión `"null"`) pasaba en verde con el mismo mutante, que era el agujero señalado en la revisión de la PR #4.
  - Mutante B, sin `validarArchivo`: el test nuevo falla («se esperaba que la operación fallara»).
- REQ-PLA-008 ya estaba en `Estado: hecho`; no hubo que tocar `plan/requisitos/`. No hay patrón nuevo para `docs/arquitectura.md`.
