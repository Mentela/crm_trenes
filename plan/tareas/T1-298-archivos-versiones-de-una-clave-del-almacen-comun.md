---
id: T1-298
titulo: Archivos: lectura por versiones de una clave del almacén común, para distinguir un objeto borrado con su versión retenida de uno que nunca llegó
etapa: 1
modulo: plataforma/archivos
estado: lista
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
