---
id: T2-34
titulo: Acceso: servicios obligatorios con estacionamiento de 72 horas, suspensiones fundadas y servicios mensuales a SOFSE
etapa: 2
modulo: modulos/acceso
estado: lista
depende: [T2-22, T2-33]
requisitos: [REQ-ACC-024, REQ-ACC-025, REQ-ACC-032]
requiere_humano: false
---

## Objetivo

Registrar los servicios obligatorios incluidos en el peaje y su prestación, las suspensiones fundadas de servicios y el registro mensual de servicios al operador de pasajeros. La notificación de la suspensión es T2-56 y el acta conjunta T2-58.

## Criterio de aceptación

- Cada servicio prestado queda registrado por tren y operador; con `trafico.estacionamiento.72h` (T2-22, por nombre con esquema propio, lector tolerante, ADR 0009 §3) se calcula la permanencia de cada unidad en tránsito y se avisa a las 72 h (nota «Interpretación: validar con el asesor»); un servicio pedido y no prestado queda como incidente (test REQ-ACC-024).
- Publica `acceso.servicio-incluido.catalogo` con el catálogo de servicios incluidos en el peaje, para que peaje rechace un cargo por uno de ellos (T2-35) (test REQ-ACC-024).
- Una suspensión o negativa de servicio no se registra sin una de las cuatro causas y su fundamento, y queda como incidente; el listado por operador y período muestra causa, duración y fundamento (test REQ-ACC-025).
- Los servicios prestados al operador de pasajeros quedan registrados por mes con sus consumos y publican `acceso.servicios-pasajeros.mes` (operador, mes, servicios, horas de jornal, litros, suministros), que usa peaje (T2-35) (test REQ-ACC-032).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** registrar un servicio prestado, una suspensión o negativa de servicio y los consumos del mes del operador de pasajeros, y versionar el catálogo de servicios incluidos, exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`, o `subcontratista` con el ramal en su alcance (REQ-ACC-030); `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador con la línea en su alcance ve solo lo suyo y recibe 403 al registrarlo (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-ACC-024 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-ACC-025 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-56.
- Deja REQ-ACC-032 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-58.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.4 y 13; técnico 6.1; convenios de pasajeros del anexo 4; anexo IV 5.2
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
