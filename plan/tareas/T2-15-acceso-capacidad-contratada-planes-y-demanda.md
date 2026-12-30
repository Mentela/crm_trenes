---
id: T2-15
titulo: Acceso: contratos anuales de capacidad, planes de carga con evento para peaje y demanda verificada de 12 meses
etapa: 2
modulo: modulos/acceso
estado: lista
depende: [T2-10, T2-92, T2-93, T2-95]
requisitos: [REQ-ACC-007, REQ-ACC-008, REQ-ACC-029]
requiere_humano: false
---

## Objetivo

Registrar la contratación anual anticipada de capacidad contra la disponible que informa tráfico, los planes de carga anuales y mensuales de los operadores y la demanda verificada de los últimos 12 meses.

## Criterio de aceptación

- Cada contrato de capacidad registra operador, año, tramos por ramal y km, franjas y trenes por día; no se contrata más que la capacidad disponible del sector (proyección de `trafico.capacidad.calculada`) y el rechazo se funda; un contrato registrado después de iniciado su período queda «fuera de término»; la capacidad contratada y la disponible por tramo se consultan a una fecha (test REQ-ACC-007).
- **La capacidad por tramo pasa por el orden del ADR 0025** («El orden de un pedido»), con tipo `capacidad`, su versión y su `publicacionId`. Un vinculado que pide la de un tramo sin publicar recibe 404 y queda registrado con `auditarConsultaNoPublicada`; la publicada queda registrada con su `publicacionId`; un operador fuera de alcance recibe 404 (tests REQ-ACC-019).
- Un plan de carga sin origen, destino, recorrido, producto, cantidad o material rodante no se admite; la falta de plan mensual de un operador con convenio genera una alerta al empezar el mes (tarea programada en `src/worker.ts`); el pedido de escalonar un plan registra el tramo congestionado y su fundamento (test REQ-ACC-008).
- Al aprobarse un plan se publica `acceso.plan-de-carga.aprobado` con las toneladas brutas y los km declarados por operador, convenio, tramo y período, y la versión del plan, documentado en `SPEC.md`, que usan peaje (T2-36) y tráfico (T2-20) (test REQ-ACC-008).
- Con los contratos de capacidad, los planes aprobados y los contratos de largo plazo registrados, se obtiene por línea la demanda de la ventana móvil de 12 meses hasta una fecha de corte; el mismo corte da el mismo resultado (test REQ-ACC-029).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** el operador carga sus planes de carga (la empresa sale del usuario autenticado); registrar un contrato de capacidad o uno de largo plazo, aprobar o rechazar un plan y pedir su escalonamiento exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`, o `subcontratista` con el ramal en su alcance (REQ-ACC-030); `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador con la línea en su alcance que aprueba su propio plan recibe 403 y no se publica `acceso.plan-de-carga.aprobado` (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-ACC-007 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-008 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-029 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.4, 7.2.5, 7.2.10.2 y 24.1.2; técnico 5.4 y 6.1
- [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada por la sesión de revisión al partir T2-07, 2026-12-30: la capacidad que acceso guarda no se le muestra a un vinculado antes de su publicación: el rechazo auditado va acá, que es la primera que la muestra.
- Ajustada el 2026-12-30 por [T2-99](T2-99-plan-ajustar-las-tareas-por-el-adr-0025.md), por el [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md), ya aceptado: suma T2-92, T2-93 y T2-95, y lleva el rechazo y el registro de la capacidad no publicada.
