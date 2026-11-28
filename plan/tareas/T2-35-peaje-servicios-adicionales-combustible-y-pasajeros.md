---
id: T2-35
titulo: Peaje: servicios adicionales, combustible con tope de surtidor más 10 % y valorización de servicios a pasajeros
etapa: 2
modulo: modulos/peaje
estado: lista
depende: [T2-30, T2-34]
requisitos: [REQ-PEA-014, REQ-PEA-015, REQ-PEA-016]
requiere_humano: false
---

## Objetivo

Liquidar los servicios adicionales y el combustible a los operadores dentro de sus topes, y valorizar cada mes los servicios a los operadores de pasajeros según sus convenios.

## Criterio de aceptación

- Se suscribe por nombre con esquema propio (lector tolerante, ADR 0009 §3) a `acceso.servicio-incluido.catalogo` y `acceso.servicios-pasajeros.mes` (T2-34).
- Solo se liquida un servicio del catálogo de servicios adicionales y del tarifario del convenio del operador, con la prestación registrada por tren y fecha; un renglón por un servicio incluido en el peaje se rechaza; si el mismo servicio tiene precios distintos para dos operadores en el mismo período, exige el factor objetivo o genera una alerta con los dos precios; el precio de una reparación menor guarda su detalle de costos (test REQ-PEA-014).
- Cada venta de combustible registra operador, fecha, lugar, litros y precio por litro; la referencia es el precio de surtidor de YPF del gasoil vigente a esa fecha con su fuente, o el de la Autoridad Regulatoria si hay uno vigente, que prevalece; una venta a más del 110 % no se liquida; una venta sin referencia para su fecha queda retenida con alerta (test REQ-PEA-015).
- Fija el contrato del acta conjunta que consume: `acceso.acta-conjunta.firmada` (operador, mes, consumos, huella del acta) por nombre con esquema propio, documentado en `SPEC.md`; acceso (T2-58) lo publica con al menos esos campos.
- La liquidación de un mes a un operador de pasajeros aplica la tarifa por hora de jornal vigente, el precio del combustible de la factura de YPF por los litros del acta y el prorrateo de cada suministro sobre la factura del prestador; no se liquida un mes sin su acta firmada; un cambio de tarifa o de precio exige la revisión trimestral que lo funda; la liquidación queda vinculada al acta y a las facturas (test REQ-PEA-016).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** registrar una prestación, una venta de combustible, un precio de referencia o un factor objetivo y liquidar un servicio exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`, o `subcontratista` con el ramal en su alcance (REQ-ACC-030); `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-58). Un operador con la línea en su alcance recibe 403 (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-PEA-014 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-PEA-015 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-PEA-016 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/PEA.md](../requisitos/PEA.md)
- Contrato 7.2.4.1, 13 y 7.4.4 a 7.4.8; técnico 6.2; convenios de pasajeros del anexo 4; anexo IV 5.2
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)
- [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) (contrato de eventos fijado por el consumidor)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): la separación de funciones admite al `subcontratista` con el ramal en su alcance (REQ-ACC-030), como T2-08, en lugar de remitir a T2-32, que no es ancestro y no hace falta para eso.
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): se enlaza en las fuentes el ADR 0012, que respalda el contrato de eventos fijado por el consumidor.
