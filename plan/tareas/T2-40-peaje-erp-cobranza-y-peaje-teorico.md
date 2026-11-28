---
id: T2-40
titulo: Peaje: liquidaciones al ERP, cobranza imputada y peaje teórico de los trenes propios
etapa: 2
modulo: modulos/peaje
estado: lista
depende: [T2-36]
requisitos: [REQ-PEA-021, REQ-PEA-013]
requiere_humano: false
---

## Objetivo

Mandar cada liquidación aprobada al ERP por evento, recibir el comprobante y la cobranza, y liquidar como peaje teórico los trenes del concesionario como operador.

## Criterio de aceptación

- Aprobar una liquidación publica `peaje.liquidacion.aprobada` con empresa, operador, período, renglones, moneda US$ y la referencia, documentado en `SPEC.md` (test REQ-PEA-021).
- Fija el contrato de lo que vuelve del ERP (que todavía no existe): `erp.comprobante.emitido` (referencia, número, fecha) y `erp.cobro.informado` (referencia, importe, fecha), por nombre con esquema propio (lector tolerante, ADR 0009 §3), documentados en `SPEC.md`; el procesamiento es idempotente aunque el evento llegue repetido; el comprobante queda en la liquidación y los cobros se imputan y alimentan el peaje percibido; una liquidación sin comprobante a las 48 h de aprobada genera una alerta (test REQ-PEA-021).
- Los trenes del concesionario como operador (marca de acceso) se liquidan cada mes como «peaje teórico» con sus TKM por el peaje máximo vigente de cada tramo y fecha, sin precio de convenio; nunca suman a los peajes percibidos ni publican el evento para el ERP (test REQ-PEA-013).
- Hay un resumen anual por línea del peaje teórico y de los peajes de terceros, que publica `peaje.resumen-anual.emitido` para finanzas (test REQ-PEA-013).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** aprobar una liquidación, imputar un cobro a mano y emitir el resumen anual exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`, o `subcontratista` con el ramal en su alcance (REQ-ACC-030); `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-58). Un operador con la línea en su alcance que aprueba una liquidación de su convenio recibe 403 y no se publica `peaje.liquidacion.aprobada` (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-PEA-021 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-PEA-013 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/PEA.md](../requisitos/PEA.md)
- Contrato 13, 24.1.4.1 inc. 1 y 21.2.4.2; técnico 9.3.1
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)
- [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) (contrato de eventos fijado por el consumidor)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): la separación de funciones admite al `subcontratista` con el ramal en su alcance (REQ-ACC-030), como T2-08, en lugar de remitir a T2-32, que no es ancestro y no hace falta para eso.
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): se enlaza en las fuentes el ADR 0012, que respalda el contrato de eventos fijado por el consumidor.
