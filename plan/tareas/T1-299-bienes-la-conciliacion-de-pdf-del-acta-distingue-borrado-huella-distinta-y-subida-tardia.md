---
id: T1-299
titulo: Bienes: la conciliación de PDF del acta distingue un objeto borrado con su versión retenida, una huella distinta y una subida que llegó tarde
etapa: 1
modulo: modulos/bienes
estado: hecha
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
- **La huella que vale es la recalculada (revisión de la PR #309, medio):** para decidir `asentada`, `huella-distinta` y `borrada-con-retencion`, la huella del objeto es el SHA-256 **recalculado** de su contenido, leído con `leer` (de la versión exacta: la vigente, o el `VersionId` retenido debajo de la marca de borrado), no el metadato `sha256` que devuelve `consultar` (HEAD), que escribe quien sube y puede no coincidir con el contenido. El metadato se puede guardar aparte en la auditoría, pero nunca decide el estado. Tests: un objeto con el metadato `sha256` de la intención y **otro contenido** queda `huella-distinta` (con la huella recalculada), nunca `asentada`; uno con el contenido correcto y el metadato de otra huella (o sin metadato) se resuelve por el contenido; con marca de borrado, la huella guardada de la versión retenida es la recalculada de esa versión.
- **Una `fallida` reexaminada que sigue ausente no se reporta ni se audita de nuevo (revisión de la PR #309, bajo):** si la corrida vuelve a mirar una `fallida` y el objeto sigue sin estar, no escribe auditoría, no emite alerta ni log de nivel `warn` o `error` y no la cuenta como conciliada en el resultado de la corrida; solo cambia algo cuando el objeto aparece. Los asserts de la #307 sobre lo que se audita y se reporta en cada corrida (por ejemplo «REQ-BIE-006: el archivo no está: la intención pasa a fallida» y «REQ-BIE-006: un error del almacén la deja pendiente para la próxima corrida y sigue con las demás, con un log sin contenido») siguen pasando sin cambios. Test nuevo: dos corridas seguidas sobre una `fallida` cuyo objeto sigue ausente dejan la misma cantidad de registros de auditoría y de alertas que después de la primera.
- La migración que agregue estados o columnas es nueva (una aplicada no se edita) y mantiene los grants mínimos de la 0012.
- Tests con `REQ-BIE-006` en el título, contra PostgreSQL y MinIO reales: marca de borrado encima de la versión → `borrada-con-retencion` con el `VersionId` y la alerta; objeto con otra huella → `huella-distinta` y alerta, nunca `asentada`; intención `fallida` cuyo objeto aparece después → la corrida siguiente la resuelve; los tests de la #307 siguen pasando sin cambiar sus asserts.
- `modulos/bienes/SPEC.md` describe los estados nuevos y sus alertas. Ningún test existente se afloja. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #309 (T1-296), sesión del 2026-12-14/15 sobre `832a62f`: un medio (huella recalculada) y un bajo (`fallida` reexaminada).
- Revisión de la PR #307 (T1-217), 2026-12-14, hallazgos 1 (medio), 2 y 3 (bajos con efecto legal); revisión independiente de la #307 (nit de la huella).
- ADR 0017 (A + D); contrato 5.4.2 y 34.3; REQ-BIE-006.
- `origin/tarea/T1-217` (`ea98f36`): `modulos/bienes/src/aplicacion/conciliacionDePdfsDelActa.ts` (`documentoQueLaNombra` y la marca `asentada`, línea 187; la consulta al almacén, línea 172).

## Notas

- Creada el 2026-12-14 por [T1-296](T1-296-plan-seguimientos-de-las-pr-305-a-308-y-el-intermitente-de-la-conciliacion-de-fotos.md).
- **Humana:** depende de T1-217 y T1-298, humanas, y toca la conciliación de una constancia con efecto legal (instrucción 8 de T0-30).
- Ajustada el 2026-12-15 por [T1-301](T1-301-plan-seguimientos-de-las-pr-309-a-312-y-enmienda-del-adr-0020.md) (revisión de la PR de plan #309): huella recalculada con `leer` en vez del metadato de HEAD (medio) y `fallida` reexaminada sin reportes ni auditorías repetidas (bajo).
- El registro de la tarea programada en `apps/worker` sigue siendo [T1-218](T1-218-worker-registrar-la-conciliacion-de-los-pdf-huerfanos-del-acta-del-inventario-inicial.md).
- **Hecha el 2026-12-18 (agente autónomo).** Plan y resultado:
  1. Migración nueva `0014-conciliacion-de-pdfs-borrados-huella-distinta-y-fallidas.sql` (la 0012 no se edita; sin tablas ni columnas nuevas, así que los grants de la 0012 quedan como están): estados `borrada-con-retencion` y `huella-distinta`, finales; `fallida` puede pasar a `asentada`, `huerfana`, `borrada-con-retencion` o `huella-distinta`; índice parcial de las fallidas. **Número:** la 0013 es de la PR abierta de T1-273 (`0013-limite-de-cargas-de-fotos.sql`); esta usa la 0014 para no chocar. El migrador aplica por nombre y admite el hueco, así que se integran en cualquier orden; si T1-273 cambiara de número, revisar que no quede otra 0014.
  2. `conciliacionDePdfsDelActa.ts`: la huella que decide es el SHA-256 recalculado del contenido de la versión exacta (la vigente o la retenida debajo de la marca), leído en streaming por `urlFirmada` con `PLAZO_DE_LA_LECTURA_DE_UN_PDF_MS` (2 min); el metadato de HEAD va aparte en la auditoría (`huellaDelMetadato`). La marca de borrado se ve con `versionesDe` (T1-298). Alertas con `log.error` (o `warn` si el log no lo tiene), sin contenido. Las `fallida` se reexaminan después de las pendientes hasta `TOPE_PARA_REEXAMINAR_UNA_FALLIDA_MS` (30 días, con su porqué en el código y en `SPEC.md`); si siguen ausentes, ni auditoría ni log ni resultado. El resultado suma `borradasConRetencion` y `huellasDistintas` solo cuando hay alguna, para que los asserts de la #307 (`toEqual` del resultado vacío) pasen sin cambios.
  3. `worker.ts`: la tarea exige además `versionesDe` al armarse; el `log` del contexto admite `error` opcional (pino lo trae).
  4. Tests `REQ-BIE-006` nuevos en `conciliacionDePdfsDelActa.test.ts` contra PostgreSQL y MinIO reales; los de la #307 no cambiaron.
- **Por qué no `leer`:** `leer` de `@crm/archivos` lanza `huella-no-coincide` cuando el contenido no coincide con su metadato (o no hay metadato) y no devuelve la huella recalculada, así que no puede resolver «contenido correcto con metadato de otra huella» ni dar la recalculada de un contenido cambiado. Seguimiento sugerido (otro módulo, no se toca acá): una lectura de `@crm/archivos` que devuelva la huella recalculada y la del metadato sin rechazar (por ejemplo, `leer({ clave, version }, { verificar: false })`), para reemplazar la lectura por URL firmada.
- **Pendiente por la PR abierta de T1-273:** `EstadoDeIntencionDePdf` de `db/esquema.ts` todavía no nombra los dos estados nuevos (la indicación de la sesión fue no tocar `esquema.ts` mientras esa PR esté abierta). Por eso la marca va con SQL (`sql\`update …\``) y el tipo ampliado vive en `EstadoDeLaConciliacionDePdf`. Cuando se integre T1-273, sumar los dos estados a `EstadoDeIntencionDePdf` y volver a la marca con Kysely.
- El archivo de la tarea se llama `…-distingue-borrado-huella-distinta-y-subida-tardia.md`, no `…-distingue-un-objeto-borrado-con-su-version.md` como decía la indicación de la corrida: es el mismo T1-299.
- **Verificación (2026-12-18):** `pnpm verificar` corrido tres veces. Lint, tipos, límites y trazabilidad dieron verde, y pasaron 5197 de 5199 tests, entre ellos todos los de `modulos/bienes`. Las fallas fueron solo de `plataforma/db/src/limpieza.test.ts` (y una vez del tope de 1 s de `plantilla.test.ts`): esa prueba limpia con un reloj adelantado todas las bases `crm_prueba_*` del PostgreSQL de `pnpm infra`, que en esta corrida compartían unos 65 agentes en paralelo, y encuentra las suyas en uso. No toca nada de este cambio y no es de este módulo; queda para que CI lo confirme en un entorno aislado.
