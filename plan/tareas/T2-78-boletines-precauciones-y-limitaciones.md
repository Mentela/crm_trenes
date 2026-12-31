---
id: T2-78
titulo: Boletines: precauciones de Vía y Obras y limitaciones exigidas por trabajos o sucesos no establecidas
etapa: 2
modulo: modulos/boletines
estado: lista
depende: [T2-01, T2-12, T2-73, T2-98]
requisitos: [REQ-BOL-017, REQ-BOL-018]
requiere_humano: true
---

## Objetivo

Que cada precaución temporaria la ordene Vía y Obras y la emita el centro de control como renglón de un BV, y detectar las limitaciones exigidas que no se establecieron.

## Criterio de aceptación

- Solo un agente de la lista de autorizados de Vía y Obras ordena una precaución, con ramal, km de inicio y fin, velocidad o carga máxima, motivo y vigencia; el Operador de Control la emite como renglón de un BV vinculado a la orden; una orden sin emitir dentro del lapso configurable genera una alerta; levantarla exige la orden de Vía y Obras y anula el renglón (T2-73); una precaución señalizada por la cuadrilla antes de la orden se registra con la hora del aviso al PCC (test REQ-BOL-017).
- **Se aplica el [ADR 0026](../../docs/adr/0026-frontera-con-la-seguridad-vital.md).** Quien ordena levantar la precaución y quien la levanta en el centro de control son personas distintas, aunque una tenga las dos designaciones. Una precaución que llega al final de su vigencia no se levanta sola: queda «vencida, sin baja» y avisa (tests REQ-BOL-017).
- Un trabajo de mantenimiento u obras o un suceso marcado «exige limitación» (por nombre con esquema propio, lector tolerante, ADR 0009 §3, documentado en `SPEC.md`) con ramal y tramo de km: si a la hora de inicio no hay un renglón vigente que cubra el tramo, se genera la alerta «limitación no establecida» por tramo y por día hasta que se emita; cerrar un corte de vía exige un BV con las velocidades máximas del tramo o la constancia fundada de que rige la del itinerario (test REQ-BOL-018; nota «Interpretación: validar con el asesor»).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-BOL-017 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BOL-018 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BOL.md](../requisitos/BOL.md)
- DSO V.13.1 a V.13.3; técnico 7.6 y 26.5.2; anexo IV 5.2
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada el 2026-12-30 por [T2-99](T2-99-plan-ajustar-las-tareas-por-el-adr-0025.md) (revisión de la PR #625): espera a [T2-98](T2-98-worker-registrar-el-suscriptor-de-precauciones-de-la-red.md). Sin ese suscriptor, un evento de este módulo no llega nunca a la red. La carga máxima de una precaución va en el mismo contrato que la velocidad.
- Ajustada el 2026-12-31 por [T2-123](T2-123-plan-la-frontera-con-la-seguridad-vital-y-seguimientos.md): suma un criterio del [ADR 0026](../../docs/adr/0026-frontera-con-la-seguridad-vital.md).
