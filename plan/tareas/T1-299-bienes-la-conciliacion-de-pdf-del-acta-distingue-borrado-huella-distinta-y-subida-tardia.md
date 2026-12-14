---
id: T1-299
titulo: Bienes: la conciliación de PDF del acta distingue un objeto borrado con su versión retenida, una huella distinta y una subida que llegó tarde
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-217, T1-298]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Seguimientos de la revisión de la PR #307 (T1-217, sesión de revisión del 2026-12-14, sobre `ea98f36`). El acta del inventario inicial y sus comunicaciones tienen efecto legal (ADR 0017; contrato 5.4.2 y 34.3), así que los tres hallazgos van a tarea y no a deuda. Todo en `modulos/bienes/src/aplicacion/conciliacionDePdfsDelActa.ts` (T1-217).

## Criterio de aceptación

- **Borrado con la versión retenida (medio).** Si la clave de una intención tiene una marca de borrado y debajo una versión (lectura de [T1-298](T1-298-archivos-versiones-de-una-clave-del-almacen-comun.md)), la intención **no** queda `fallida`: pasa a un estado propio (por ejemplo `borrada-con-retencion`) que guarda el `VersionId` retenido y su huella, y se emite una alerta (log `error` con la clave y la versión, sin el contenido) porque es un indicio de manipulación del almacén. El estado es final para la conciliación (no se vuelve a tocar sola) y queda en la auditoría.
- **Huella distinta (bajo, efecto legal).** Antes de marcar `asentada`, se compara la huella del objeto hallado en el almacén con la de la intención. Si no coinciden, la intención pasa a un estado propio (por ejemplo `huella-distinta`) con las dos huellas, y alerta. `asentada` exige que coincidan.
- **Subida tardía (bajo, efecto legal).** Hoy una subida que tarda más de `ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS` (1 h) queda `fallida`, que es final, y si el objeto aparece después queda retenido sin marca. `fallida` deja de ser final: la conciliación vuelve a mirar las `fallida` (con un tope de antigüedad o de reintentos con nombre y su porqué) y, si el objeto aparece, la resuelve como `huerfana`, `asentada` o `huella-distinta` según corresponda. O se elige otro diseño equivalente que lo explique en `SPEC.md`.
- La migración que agregue estados o columnas es nueva (una aplicada no se edita) y mantiene los grants mínimos de la 0012.
- Tests con `REQ-BIE-006` en el título, contra PostgreSQL y MinIO reales: marca de borrado encima de la versión → `borrada-con-retencion` con el `VersionId` y la alerta; objeto con otra huella → `huella-distinta` y alerta, nunca `asentada`; intención `fallida` cuyo objeto aparece después → la corrida siguiente la resuelve; los tests de la #307 siguen pasando sin cambiar sus asserts.
- `modulos/bienes/SPEC.md` describe los estados nuevos y sus alertas. Ningún test existente se afloja. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #307 (T1-217), 2026-12-14, hallazgos 1 (medio), 2 y 3 (bajos con efecto legal); revisión independiente de la #307 (nit de la huella).
- ADR 0017 (A + D); contrato 5.4.2 y 34.3; REQ-BIE-006.
- `origin/tarea/T1-217` (`ea98f36`): `modulos/bienes/src/aplicacion/conciliacionDePdfsDelActa.ts` (`documentoQueLaNombra` y la marca `asentada`, línea 187; la consulta al almacén, línea 172).

## Notas

- Creada el 2026-12-14 por [T1-296](T1-296-plan-seguimientos-de-las-pr-305-a-308-y-el-intermitente-de-la-conciliacion-de-fotos.md).
- **Humana:** depende de T1-217 y T1-298, humanas, y toca la conciliación de una constancia con efecto legal (instrucción 8 de T0-30).
- El registro de la tarea programada en `apps/worker` sigue siendo [T1-218](T1-218-worker-registrar-la-conciliacion-de-los-pdf-huerfanos-del-acta-del-inventario-inicial.md).
