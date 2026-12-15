---
id: T1-298
titulo: Archivos: lectura por versiones de una clave del almacén común, para distinguir un objeto borrado con su versión retenida de uno que nunca llegó
etapa: 1
modulo: plataforma/archivos
estado: hecha
depende: []
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #307 (T1-217), hallazgo medio con efecto legal (el acta del inventario inicial, ADR 0017). La conciliación de PDF del acta marca `fallida` una clave cuyo objeto tiene una **marca de borrado** encima, como si el PDF nunca hubiera llegado, aunque con COMPLIANCE la versión sigue retenida: se pierde el rastro de una evidencia y el indicio de una manipulación. Para distinguirlo, `@crm/archivos` tiene que poder listar las versiones y marcas de borrado de **una clave** del almacén común (hoy solo lo hace el almacén de anclas de T1-287, sobre su propio bucket). La parte de `modulos/bienes` es [T1-299](T1-299-bienes-la-conciliacion-de-pdf-del-acta-distingue-borrado-huella-distinta-y-subida-tardia.md).

## Criterio de aceptación

- Una función del almacén común (por ejemplo `versionesDe(clave, { signal })`) lista con `ListObjectVersions` (prefijo exacto, filtrando por clave igual) **todas** las versiones y marcas de borrado de esa clave, con `VersionId`, si es marca, `LastModified` y, para cada versión, su modo y fecha de retención si el permiso lo permite (o sin ellos, y lo dice). Pagina hasta el final con la misma regla de terminación que T1-297 (marcadores vistos o tope de páginas).
- Solo claves del almacén común (`validarClaveComun`): nunca `auditoria/anclas/` ni `exportaciones/`.
- Lo que necesite de IAM (`s3:ListBucketVersions` sobre el bucket de evidencias para la credencial del worker) queda escrito en `SPEC.md` y en la sección c de `plan/handoff-cierre.md` si cambia algo de `infra/`.
- Tests con REQ-BIE-006 contra MinIO: una clave con una versión; con una marca de borrado encima (hecha con un `DeleteObject` directo) aparecen la versión retenida y la marca; una clave que nunca existió da lista vacía; una clave fuera del almacén común se rechaza sin llamar a S3.
- Ningún test existente se afloja. Nada cambia fuera de `plataforma/archivos`. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #307 (T1-217), 2026-12-14, hallazgo 1 (medio, efecto legal); ADR 0017 (A + D); ADR 0002 (COMPLIANCE); contrato 5.4.2 y 34.3; REQ-BIE-006.
- Precedente: el listado por versiones del almacén de anclas (T1-287, `plataforma/archivos/src/anclas.ts`).

## Notas

- Creada el 2026-12-14 por [T1-296](T1-296-plan-seguimientos-de-las-pr-305-a-308-y-el-intermitente-de-la-conciliacion-de-fotos.md).
- **Humana:** `plataforma/archivos` es zona marcada y la consume una conciliación con efecto legal.
- **Plan (2026-12-15):** (1) tests de `versionesDe` en `src/almacen.test.ts` contra MinIO, con REQ-BIE-006 en el título; (2) extraer la paginación de ListObjectVersions con la regla de T1-297 a `paginasDeVersiones` de `src/s3.ts` y usarla desde `anclas.ts` (sin cambiar su comportamiento: sus tests siguen igual) y desde el almacén común; (3) `versionesDe` en `crearAlmacen`; (4) `SPEC.md` con el contrato y la IAM.
- **Hecho (2026-12-15):** `versionesDe(clave, { signal })` en `AlmacenS3` (`plataforma/archivos/src/almacen.ts`). Lista con ListObjectVersions (prefijo = la clave, filtro por clave igual) todas las versiones y marcas de borrado: `{ clave, version, modificado, ultima, marcaDeBorrado }` y, solo en las versiones, `retencion` (`bloqueada` con modo y fecha, `sin-retencion` si S3 da `NoSuchObjectLockConfiguration`, `sin-permiso` si da 403 `AccessDenied`; cualquier otra falla se propaga). Corta en la primera página que trae otra clave (S3 lista en orden y la clave exacta es la primera de su prefijo). Rechaza con `clave-de-otro-almacen` o `clave-invalida` sin llamar a S3; bucket inexistente lanza un error que nombra `ARCHIVOS_S3_BUCKET`; con `signal` vencido no manda nada. `consultar` reusa la misma lectura de retención (mismo comportamiento).
- Tests (REQ-BIE-006, MinIO real): una versión; marca de borrado por `DeleteObject` directo encima (aparecen la marca, última, y la versión retenida COMPLIANCE; `consultar` da `null`); clave que nunca existió da `[]`; clave vecina con el mismo prefijo no se lista; versión sin retención; sin permiso de retención; otra falla de retención se propaga; paginación con 2 por página; marcadores que alternan cortan en 3 pedidos; plazo vencido; bucket inexistente; claves de anclas y exportaciones rechazadas sin comandos a S3.
- **IAM:** el worker necesita `s3:ListBucketVersions` sobre el bucket de evidencias y `s3:GetObjectRetention` (escrito en `plataforma/archivos/SPEC.md`). No cambia nada de `infra/`, así que no se tocó `plan/handoff-cierre.md` (fuera del alcance de esta tarea): conviene que una tarea de plan sume `s3:ListBucketVersions` a la fila de la política IAM de la sección c, junto a `s3:GetObjectRetention` de T1-283.
- REQ-BIE-006 ya estaba en `Estado: hecho`; no se cambió.
- Revisión: no había herramienta de subagentes en la sesión autónoma; se hizo una revisión propia con el rol de `revisor-codigo` (requisitos, correctitud, tests, reglas). Hallazgo corregido: el orden de la lista no es cronológico, ahora documentado (`ultima` dice qué está encima). Sin problemas críticos ni altos abiertos. Sigue marcada `requiere_humano` (zona con efecto legal).
