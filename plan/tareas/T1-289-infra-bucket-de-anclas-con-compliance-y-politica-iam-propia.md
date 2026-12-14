---
id: T1-289
titulo: Infra: bucket dedicado de anclas con COMPLIANCE, política IAM propia (solo el worker escribe, sin borrado; la API solo lee versiones) y administración separada de la base
etapa: 1
modulo: infra
estado: lista
depende: [T1-287]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Parte de `infra/` del [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md), aceptado por delegación de Lorenzo el 2026-12-14 («A con enmiendas», revisión de la PR #301, T1-257). Los anclajes de la cadena de auditoría van en un bucket propio con bloqueo COMPLIANCE, que solo el worker escribe y la API solo lee. El bucket y sus permisos son configuración del despliegue y archivos de control (`infra/`, `docker-compose.yml`, `.env.example`): **la hace una persona**, no un agente.

## Criterio de aceptación

- **Bucket dedicado** (ADR 0021, punto 2), en el MinIO de desarrollo (`pnpm infra --profile archivos`) y en producción: distinto del de evidencias y del de exportaciones, con versionado y bloqueo de objetos habilitados desde la creación y COMPLIANCE. **Lo crea y comprueba su administrador** (ADR 0021, puntos 2 y 8), con su propia credencial: la aplicación no crea el bucket ni lee su configuración de bloqueo ([T1-287](T1-287-archivos-almacen-de-anclas-con-versiones-escritura-condicional-y-retencion-fija.md) no llama a `asegurarBucketConBloqueo`). Su nombre llega a la API y al worker por la variable que fije [T1-287](T1-287-archivos-almacen-de-anclas-con-versiones-escritura-condicional-y-retencion-fija.md) (documentada en `.env.example` sin valores secretos).
- **Política del worker** (la identidad S3 del worker, la que va con `crm_worker`, **único principal que escribe** sobre el bucket, ADR 0021, punto 2): `s3:PutObject` (con la condición `If-None-Match` si el proveedor la soporta en la política), `s3:PutObjectRetention`, `s3:ListBucketVersions` y `s3:GetObjectVersion` sobre ese bucket y el prefijo `auditoria/anclas/` (List y GetObjectVersion porque el worker lee los anclajes antes de anclar, ADR 0021, punto 4, y [T1-290](T1-290-worker-anclar-la-cabeza-con-periodo-fijo-y-publicar-los-anclajes-en-el-almacen-de-anclas.md)); **sin** `s3:DeleteObject`, `s3:DeleteObjectVersion`, `s3:BypassGovernanceRetention`, `s3:PutBucketPolicy`, `s3:PutObjectLockConfiguration`, `s3:CreateBucket`, `s3:ListBucket` ni `s3:GetBucketObjectLockConfiguration`.
- **Política de la API**: solo `s3:ListBucketVersions` y `s3:GetObjectVersion` sobre ese bucket (sin `s3:CreateBucket`, `s3:ListBucket` ni `s3:GetBucketObjectLockConfiguration`); una credencial distinta de la del almacén de evidencias.
- **Nadie más escribe**: ninguna otra credencial de la aplicación (la de evidencias, la de exportaciones, la del migrador) tiene permisos sobre el bucket de anclas. Es un bucket aparte y no un prefijo del de evidencias porque la API ya escribe sobre `crm-evidencias` (`apps/api/src/composicion.ts`, línea 95). La condición `If-None-Match` la pone el cliente; **no se da por hecho** que el bucket la exija (ADR 0021, punto 1): el administrador la **impone con la política** si el proveedor lo permite, o **comprueba** qué pasa sin ella. Si no se puede imponer, la defensa es la lectura por versiones de T1-288 y la PR lo dice.
- *Alternativa anotada (ADR 0021, punto 7), sin cambiar la decisión:* el administrador puede definir además una **retención por omisión** del bucket (bloqueo COMPLIANCE con los días de la concesión más 10 años, contrato 24.3.3). No reemplaza la constante del código de [T1-287](T1-287-archivos-almacen-de-anclas-con-versiones-escritura-condicional-y-retencion-fija.md): cubre una escritura que omita los encabezados de retención. Si se configura, la PR lo dice y la comprobación manual la muestra.
- **Administración separada** (punto 8): la cuenta o el rol que administra el bucket de anclas (IAM, política, ciclo de vida) es de una persona o un equipo distinto de quien opera la base de datos (`crm_migrador`, superusuario de la base gestionada). Queda escrito quién es cada uno en el runbook del despliegue y en la fila de la sección d de `plan/handoff-cierre.md`.
- **Credencial de escritura del worker custodiada por el administrador del bucket** (punto 8): la identidad S3 de escritura del worker no la tiene ni la puede leer quien opera la base; llega al proceso del worker como identidad de carga de trabajo o rol del entorno (no como clave estática en una variable que el operador de la base pueda ver). Con ella se podrían escribir anclajes canónicos a medida, y una política IAM no puede exigir la forma canónica de la clave. El runbook dice quién la custodia y cómo se rota.
- **Despliegue de la API y del worker fuera del alcance de quien opera la base** (punto 8): sus variables (bucket y endpoint de anclas) y su red hacia S3 las controla otra persona, para que el operador de la base no pueda provocar el 503 de antes del recorrido. Queda en el runbook y en la fila de la sección d.
- **Monitor de frescura del bucket** (ADR 0021, «Límites», «Ventana de exposición», mitigación (a)): un chequeo periódico, a cargo del administrador del bucket e **independiente de la base** (no usa pg-boss, ni la base, ni las credenciales de la aplicación: lista versiones con una credencial de solo lectura propia), alerta si el anclaje de mayor secuencia tiene un `LastModified` de más de **1,5 períodos** (`PERIODO_DE_ANCLAJE_MS` de T1-288). Queda en el runbook quién recibe la alerta.
- **Runbook de manipulación** (ADR 0021, punto 3, «Cómo se sale de una manipulación»): los objetos manipulados no se borran (COMPLIANCE); el administrador los conserva como evidencia, rota la credencial y escala a una persona, que decide con un ADR nuevo un bucket de anclas nuevo.
- Comprobación manual, con su evidencia en la PR: con la credencial del worker, un segundo `PutObject` **sin** `If-None-Match` a una clave existente es rechazado por la política, o la PR muestra que no se pudo imponer y que deja una segunda versión (que T1-288 lee como manipulación); con `If-None-Match`, un segundo `PutObject` a la misma clave falla y un `DeleteObject` es rechazado; con la de la API, un `PutObject` es rechazado y listar versiones funciona; con la del administrador, `GetObjectLockConfiguration` da el bloqueo habilitado.

## Fuentes

- [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md), Decisión, puntos 2 y 8, y «Límites»; ADR 0002 (almacén con bloqueo COMPLIANCE); ADR 0011 (roles separados); técnico 9.1.4; contrato 24.3.3.
- `plan/handoff-cierre.md`, sección c («Almacén S3 y MinIO») y sección d («Almacén S3 de producción» y la fila de la administración del bucket de anclas).

## Notas

- Creada el 2026-12-14 por T1-257, por la decisión del ADR 0021.
- **Humana:** toca archivos de control (`infra/`, `docker-compose.yml`, `.env.example`) y permisos de producción. Ninguna tarea automática depende de ella (instrucción 9 de T0-30): de ella dependen [T1-290](T1-290-worker-anclar-la-cabeza-con-periodo-fijo-y-publicar-los-anclajes-en-el-almacen-de-anclas.md) y T1-257, las dos humanas.
- Depende de T1-287 porque los nombres de las variables y la forma de las claves los fija esa tarea.
