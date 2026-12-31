---
id: T2-73
titulo: Boletines: anulación de boletines de vía, vigentes a cualquier fecha y control de los consignados en cada AUV
etapa: 2
modulo: modulos/boletines
estado: lista
depende: [T2-13, T2-72, T2-98]
requisitos: [REQ-BOL-009, REQ-BOL-010, REQ-BOL-027]
requiere_humano: true
---

## Objetivo

Anular en todo o en parte un boletín de vía sin borrar nada, saber qué rige a cualquier fecha y controlar los BV consignados en cada AUV.

## Criterio de aceptación

- La anulación registra qué anula (renglón, parte o todo), la hora desde la que rige, el documento anulante (BV nuevo, AUV o transmisión verbal con su colación) y su autor; genera el texto de la fórmula («BOLETIN DE VIA NRO. __ DEL (fecha) NO VALE» y sus variantes); lo anulado deja de figurar como vigente desde esa hora y sigue en el historial marcado «ANULADA»; publica `boletines.restriccion.excluida` con el contrato de T2-01 (test REQ-BOL-009).
- **Se aplica el [ADR 0026](../../docs/adr/0026-frontera-con-la-seguridad-vital.md).** Anular un renglón que restringe, en todo o en parte, guarda quién ordenó levantarlo y quién lo ejecutó, que son personas distintas, con sus horas. El evento de exclusión las lleva por su id. Si se reemplaza, primero rige la nueva (tests REQ-BOL-009).
- Dado un ramal, un tramo de km o una lista de SB y una hora, devuelve los BV y renglones vigentes que se superponen, o «NIL»; los últimos BS vigentes del sector los suma T2-75, que crea los BS (test REQ-BOL-010).
- Al recibir `trafico.auv.registrada` (T2-13, por nombre con esquema propio, lector tolerante, ADR 0009 §3) compara los BV consignados con los vigentes a la hora de emisión y, si falta alguno, la marca inconsistente y genera una alerta (test REQ-BOL-010).
- Boletines de novedades, BV y anulaciones rechazan el DELETE (test por tabla); dada una fecha y hora pasada y un ramal se reconstruyen los BV y renglones vigentes en ese momento (test REQ-BOL-027). Las tablas de BS, colaciones, copias, constancias y avisos las crean T2-74, T2-75, T2-77, T2-80 y T2-81, y la exportación completa la cierra T2-81.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-BOL-009 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-BOL-010 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-75.
- Deja REQ-BOL-027 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-81.

## Fuentes

- [plan/requisitos/BOL.md](../requisitos/BOL.md)
- RO de San Martín y Urquiza arts. 120 a 134; técnico 9.2.5 y 9.2.6
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada el 2026-12-30 por [T2-99](T2-99-plan-ajustar-las-tareas-por-el-adr-0025.md) (revisión de la PR #625): espera a [T2-98](T2-98-worker-registrar-el-suscriptor-de-precauciones-de-la-red.md). Sin ese suscriptor, un evento de este módulo no llega nunca a la red. Postergar una exclusión, o anular una parte, exige publicar un renglón nuevo.
- Ajustada en la revisión de la PR #53 (2026-11-27): deja REQ-BOL-010 y REQ-BOL-027 en curso: los BS, las colaciones, copias, constancias y avisos los crean tareas posteriores; REQ-BOL-010 lo cierra T2-75 (BS) y REQ-BOL-027 T2-81, con la exportación completa.
- Ajustada el 2026-12-31 por [T2-123](T2-123-plan-la-frontera-con-la-seguridad-vital-y-seguimientos.md): suma un criterio del [ADR 0026](../../docs/adr/0026-frontera-con-la-seguridad-vital.md).
