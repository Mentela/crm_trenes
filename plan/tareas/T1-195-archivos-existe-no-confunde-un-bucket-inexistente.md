---
id: T1-195
titulo: Archivos: existe() no confunde un bucket inexistente con una versión exportada que ya no está
etapa: 1
modulo: plataforma/archivos
estado: hecha
depende: [T1-164]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Seguimiento bajo de la revisión de la PR #198 (T1-164, ya «Lista»). `existe()` del almacén de exportaciones (`plataforma/archivos/src/exportaciones.ts`, en `desarrollo` desde `3082861`, la PR #198 integrada) manda `HeadObject` y devuelve `false` ante cualquier 404 o los códigos `NotFound`, `NoSuchKey` y `NoSuchVersion`. Si el bucket no existe (mal configurado, o borrado), S3 también responde 404 al `HeadObject`, y la descarga de T1-149 diría «archivo no disponible» (410) en lugar de fallar por configuración. El bucket se verifica con `HeadBucket` solo en `prepararBucket` (`asegurarBucketConBloqueo`, `src/s3.ts`), que corre una vez al desplegar, no al arrancar.

## Criterio de aceptación

- Una de dos, a decidir en la tarea:
  - `existe()` distingue el bucket inexistente (`NoSuchBucket`, o un `HeadBucket` que da 404) y lo propaga como error, no como `false`; o el almacén verifica el bucket con `HeadBucket` al crearse o en el primer uso, y falla con un error claro si no está; o
  - si no se cambia el comportamiento, la JSDoc de `existe` en `AlmacenDeExportaciones` dice que un bucket inexistente da `false` y que lo cubre `prepararBucket` al desplegar.
- Si cambia el comportamiento, test de integración con REQ-PLA-011 en el título contra MinIO: con un bucket que no existe, `existe()` lanza (o el almacén falla al arrancar) y no devuelve `false`. Ningún test existente se afloja.

## Fuentes

- Revisión de la PR #198 (T1-164), 2026-12-01, y revisión de la PR #199 (seguimiento).
- Técnico 9.2.6; REQ-PLA-011; ADR 0015.
- Código en `origin/desarrollo` (`3082861`, T1-164 integrada): `plataforma/archivos/src/exportaciones.ts` (`prepararBucket` y `existe()`) y `src/s3.ts` (`asegurarBucketConBloqueo`).

## Notas

- Creada por T1-186 (2026-12-01). `requiere_humano: true`: `plataforma/archivos` la integra siempre una persona, y depende de T1-164 (humana; la PR #198 ya está integrada).
- Plan y resultado (2026-12-02, agente autónomo): se elige la primera opción del criterio. `existe()` sigue mandando un solo `HeadObject`; solo cuando responde «no existe» (404, `NotFound`, `NoSuchKey`, `NoSuchVersion`) pregunta con `HeadBucket`, porque `HeadObject` no trae cuerpo y el 404 de un bucket inexistente es igual al de una versión borrada. Si `HeadBucket` da 404, lanza un `Error` de configuración que nombra el bucket (con el original en `cause`), no `false` ni un `ErrorDeDominio`; cualquier otra falla de `HeadBucket` se propaga. La consulta de una versión vigente sigue costando una sola llamada. JSDoc de `existe` actualizada.
- Test nuevo en `plataforma/archivos/src/exportaciones.test.ts` («REQ-PLA-011: con un bucket que no existe, lanza un error que lo nombra y no devuelve false»), contra MinIO real; ningún test existente cambió.
- Riesgo a mirar por quien integra: `HeadBucket` pide `s3:ListBucket`. Sin ese permiso S3 ya responde 403 (no 404) al `HeadObject` de una clave que falta, así que el camino nuevo solo corre con permisos que lo admiten.
- REQ-PLA-011 sigue `en-curso`: esta tarea no completa la exportación entera.
- Verificación local: lint, tipos, límites y trazabilidad en verde; tests 3798 de 3799 en verde. Falló solo «REQ-PLA-002: crear y borrar una base desde la plantilla tarda menos de 1 s» (`plataforma/db/src/plantilla.test.ts`, 1,9 a 6,5 s) con la máquina a carga 20–55 sobre 4 núcleos por los otros agentes en paralelo; ese paquete no importa `plataforma/archivos` y no se tocó. La primera corrida además se cortó porque el Postgres compartido se reinició («the database system is shutting down»). Hay que confirmarlo en CI.
