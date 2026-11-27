---
id: T2-04
titulo: Red ferroviaria: régimen tarifario, aptitud de cada tramo para el acceso abierto y tope de subcontratación de ramales
etapa: 2
modulo: modulos/red-ferroviaria
estado: lista
depende: []
requisitos: [REQ-RED-027, REQ-RED-028, REQ-RED-031]
requiere_humano: false
---

## Objetivo

Registrar el régimen tarifario y de operación de cada segmento, responder la aptitud de un recorrido para el acceso abierto según su clase y su situación, y controlar el tope del 30 % de subcontratación de ramales.

## Criterio de aceptación

- Cada segmento tiene un régimen vigente (regulado por defecto) con fecha y fuente; la consulta por ramal y km lo devuelve; un segmento que figura a la vez con clase exigida y con «sin circulación» sale en el informe de la carga para revisar (test REQ-RED-027).
- Dado un recorrido y una fecha, se devuelve por tramo «apto», «con condiciones adicionales (requiere aprobación del Concedente)» o «no operativo, sin obligación de reabrir», con la clase actual vigente y la situación que lo fundan (test REQ-RED-028).
- Los km operativos de cada línea a la TdP salen del inventario de inicio congelado (T1-71); un subcontrato de un ramal sin la autorización del Concedente queda «no vigente»; uno que lleva los km de ramal subcontratados por encima del 30 % de la red operativa se rechaza; los tramos no operativos a la TdP no suman al tope (test REQ-RED-031). El cálculo, en km de ramal, cita su artículo e incluye la nota «Interpretación: validar con el asesor».
- Agrega al puerto `ConsultasDeRed` `regimenTarifario(conexion, { ramal, km, fecha })` y `aptitudParaAcceso(conexion, { recorrido, fecha })`, probados contra la base. El subcontrato vigente se publica con `red-ferroviaria.subcontrato.registrado`, documentado en `SPEC.md`.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-RED-027 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-RED-028 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-RED-031 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- Contrato 7.2, 21 y 28.3.1.1 inc. 14; técnico anexo III; anexo IV 5.5
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
