---
id: T2-08
titulo: Acceso: requisitos y restricciones con justificación y condiciones especiales en vías clase 1
etapa: 2
modulo: modulos/acceso
estado: lista
depende: [T2-04]
requisitos: [REQ-ACC-015, REQ-ACC-017]
requiere_humano: false
---

## Objetivo

Registrar con su justificación todo requisito, restricción o condición aplicada a un operador, y aplicar condiciones especiales solo en tramos clase 1 con la aprobación previa del Concedente, usando la aptitud por tramo de red ferroviaria (T2-04).

## Criterio de aceptación

- Todo requisito adicional, restricción o condición aplicada a un operador se registra con su justificación y su alcance; aplicar a un tercero un requisito que no se aplica a los vinculados exige un fundamento propio; el listado por operador muestra las diferencias entre terceros y vinculados (test REQ-ACC-015).
- Con `aptitudParaAcceso` del puerto, una condición especial solo se aplica a una solicitud sobre tramos clase 1 y con la constancia de notificación y el acto de aprobación del Concedente registrados; en un tramo apto no se admite; el rechazo por un tramo no operativo cita la situación del tramo a la fecha y la causal c) de REQ-ACC-011, y el de una solicitud riesgosa en clase 1, la d) («Interpretación: validar con el asesor») (test REQ-ACC-017).
- La condición especial aprobada se publica con `acceso.condicion-especial.aprobada` (operador, convenio, tramos y vigencia), documentado en `SPEC.md`, que usa peaje (T2-30).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** registrar un requisito, una restricción o una condición aplicada a un operador, con su fundamento, y aplicar una condición especial exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`, o `subcontratista` con el ramal en su alcance (REQ-ACC-030); `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador con la línea en su alcance recibe 403, también sobre una solicitud suya (test). El registro guarda la empresa de quien lo aplica en `empresa_id` y la del operador en `operador_empresa_id` (de la solicitud o el convenio, nunca del cuerpo), por la que el operador ve lo suyo.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Primera tarea del módulo que usa `ConsultasDeRed`: la fábrica del plugin (y la de `src/worker.ts` si un suscriptor lo usa) lo recibe como propiedad opcional de sus dependencias, así `apps/*` sigue compilando; un caso de uso que lo necesita y no lo recibió falla con un error claro (test). Lo inyecta T2-48 en `apps/api` y T2-49 en `apps/worker`. Los tests del módulo usan una implementación en memoria de la interfaz.
- Pasa REQ-ACC-015 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-017 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.4 y 7.2.6; técnico 5.4 y anexo III; anexo IV 5.2
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
