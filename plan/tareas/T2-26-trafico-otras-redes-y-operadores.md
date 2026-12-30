---
id: T2-26
titulo: Tráfico: coordinación con otras redes e intercambio de datos con los operadores con respaldo manual
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-13, T2-19, T2-20, T2-21, T2-86]
requisitos: [REQ-TRA-030, REQ-TRA-031]
requiere_humano: true
---

## Objetivo

Registrar las entregas y recepciones de trenes en los empalmes con otras redes y darle a cada operador sus datos por webhook firmado, con la carga manual como respaldo.

## Criterio de aceptación

- Cada empalme o límite con otra red (puerto de red) tiene su administrador y el protocolo de entrega; una circulación que cruza ese punto exige el registro de la entrega o recepción con hora y los datos del tren enviados (test REQ-TRA-030).
- Los tramos cuya circulación gestiona otro (responsable de circulación del puerto de red) se ven pero no admiten AUV ni programación propias; las comunicaciones con autoridades quedan con constancia (test REQ-TRA-030).
- Un operador recibe por webhook firmado (`@crm/eventos`) los cambios de sus surcos, su programa, sus atrasos y sus AUV, y envía su formación (T2-21) y sus avisos por la API; cada dato guarda su fuente (test REQ-TRA-031).
- El webhook usa las suscripciones por empresa de T2-86: el operador da de alta, pausa y reactiva su suscripción con una ruta del módulo que llama `crearSuscripcion` con `empresa` del usuario autenticado (nunca del cuerpo) y, para pausar, carga la suscripción con `obtenerSuscripcion` y llama `exigir` sobre su empresa. La respuesta no devuelve la dirección entera, que puede llevar una clave: hoy `cambiarActividad` la devuelve. Tampoco va entera a la auditoría, que sale siempre completa en la exportación. Para el webhook el módulo publica eventos por operador (`trafico.operador.surco-cambiado`, `trafico.operador.programa-cambiado`, `trafico.operador.atraso-registrado` y `trafico.operador.auv-registrada`, documentados en `SPEC.md`) con solo los datos de ese operador y con la `empresa` del operador en el sobre, derivados de los eventos propios por un suscriptor idempotente. Esos cuatro se declaran externos, con su motivo ([T1-550](T1-550-eventos-un-evento-interno-no-sale-a-un-sistema-externo.md)); los demás del módulo, no. Los eventos de línea, como `trafico.programa.emitido`, que llevan trenes de varios operadores, no llevan empresa y por eso nunca llegan a la suscripción de un operador.
- Test de integración con dos operadores sobre el webhook (despachador real de `@crm/eventos` y un receptor HTTP local): cada uno recibe solo los eventos de sus trenes, ninguna entrega lleva datos del otro y un operador que pide `trafico.*` tampoco recibe los eventos de línea ni los del otro (REQ-TRA-031).
- **Ningún webhook a un operador, vinculado o no, lleva algo no publicado:** solo la respuesta a su pedido y los cambios de sus trenes (contrato 7.2.10.1). Test con una suscripción `trafico.*` y un programa versionado sin publicar: no recibe nada de los demás trenes. Tampoco los tres eventos de la toma de posesión, que llevan los números y los motivos de los trenes de todos (test).
- El CCT puede cargar a mano lo que el operador mandó por otro medio, con la fuente «manual» y el comprobante adjunto; un operador solo ve y envía datos de sus propios trenes (test de integración con dos operadores sobre la API, REQ-TRA-031).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-TRA-030 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-031 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 9.1, 9.2 y 9.3; contrato 7.1, 7.2.10.1 y 7.7
- [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md), «Webhooks»
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Revisión de la PR #53: las suscripciones de `@crm/eventos` filtraban solo por tipo y el sobre del evento no llevaba empresa, así que un operador suscripto habría recibido los datos de todos. Ahora depende de T2-86 (filtro por empresa en la plataforma), de T2-19 (atrasos) y de T2-21 (formación), que usa.
- **Humana desde el 2026-12-09** (revisión de la PR #252, por delegación de Lorenzo): T2-86, de la que depende, pasó a humana porque depende de T1-248 (grants por columna de `crm_app` y `crm_worker`); una automática no puede depender de una humana (ADR 0012, «Contexto», punto 1; T0-30, criterio 9). El alcance no cambia.
- Ajustada el 2026-12-30 por [T2-99](T2-99-plan-ajustar-las-tareas-por-el-adr-0025.md), por el [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md), ya aceptado: nada no publicado sale por webhook a un operador, porque la información tiene que llegarles a todos a la vez.
- Ajustada el 2026-12-30 por [T2-107](T2-107-plan-seguimientos-de-las-pr-642-a-649.md): suma los eventos de la toma (revisión de la PR #646).
