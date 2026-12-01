---
id: T1-151
titulo: Archivos: el almacén de exportaciones rechaza un bucket con retención COMPLIANCE por defecto y no pisa reglas ajenas
etapa: 1
modulo: plataforma/archivos
estado: lista
depende: [T1-125]
requisitos: []
requiere_humano: true
---

## Objetivo

Cerrar lo que encontró la revisión de la PR #170 (T1-125, almacén de exportaciones). Las exportaciones van al mismo bucket con bloqueo de objetos que las evidencias, en el prefijo `exportaciones/`, sin bloqueo propio y con vencimiento (ADR 0015). Si el bucket tiene una retención por defecto COMPLIANCE (`ObjectLockConfiguration.Rule.DefaultRetention`), cada exportación quedaría bloqueada sin poder borrarse ni vencer: una copia de todos los datos reservados de la concesión que nadie puede eliminar. Además, `prepararBucket` lee y reescribe la configuración de ciclo de vida del bucket, y dos escrituras cruzadas pueden perder reglas que no son suyas.

## Criterio de aceptación

- `prepararBucket` del almacén de exportaciones (`plataforma/archivos/src/exportaciones.ts`) lee `GetObjectLockConfiguration` y, si el bucket tiene `Rule.DefaultRetention` con modo `COMPLIANCE` (o cualquier retención por defecto que impida `borrar` antes del vencimiento), se niega a seguir con un error claro que dice qué regla encontró y por qué las exportaciones no pueden convivir con ella. No toca la configuración de bloqueo del bucket. Test contra MinIO: un bucket con retención por defecto COMPLIANCE hace fallar `prepararBucket` y no se escribe ninguna regla de ciclo de vida.
- Ciclo de vida sin perder reglas ajenas. Se elige una de las dos y se escribe en Notas por qué:
  - **Una sola vez al desplegar:** el comentario de `prepararBucket` y `docs/arquitectura.md` dicen que corre una sola vez al desplegar (no en cada arranque ni desde varios procesos), porque `PutBucketLifecycleConfiguration` reemplaza todas las reglas; o
  - **Releer después de escribir:** tras el `Put`, vuelve a leer la configuración y verifica que estén todas las reglas que había más la suya (`REGLA_DE_VENCIMIENTO`); si falta alguna, reintenta la fusión un número acotado de veces y, si no lo logra, falla con un error que nombra las reglas perdidas.
- Test: con una regla ajena cargada antes en el bucket, después de `prepararBucket` siguen la regla ajena y la de vencimiento de exportaciones.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #170 (T1-125), 2026-12-01.
- [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); REQ-PLA-011; técnico 9.2.6.
- AWS S3: `PutBucketLifecycleConfiguration` reemplaza la configuración completa; `GetObjectLockConfiguration` (`Rule.DefaultRetention`).

## Notas

- Creada por T1-150 (2026-12-01). Humana porque es `plataforma/archivos` y maneja la copia de los datos reservados. Depende de T1-125, que crea `exportaciones.ts` (PR #170, todavía sin integrar al crearse esta tarea).
