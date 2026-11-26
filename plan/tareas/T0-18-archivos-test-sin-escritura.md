---
id: T0-18
titulo: Archivos: probar de verdad que un rechazo no escribe en S3
etapa: 0
modulo: plataforma/archivos
estado: lista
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
