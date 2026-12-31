---
id: T2-13
titulo: Tráfico: registro de las vías libres otorgadas y bloqueos de protección
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-12]
requisitos: [REQ-TRA-019, REQ-TRA-020, REQ-TRA-013]
requiere_humano: true
---

## Objetivo

Registrar y controlar, como gestión y sin reemplazar la protección vital del STC, cada autorización de uso de vía (AUV) y cada bloqueo de protección.

## Criterio de aceptación

- Se suscribe por nombre con esquema propio (lector tolerante, ADR 0009 §3) a `stc.auv.registrada` (número, tren, tipo, SB de inicio y fin, BV consignados o «NIL», horas de aprobación y confirmación, liberaciones, anulación) y documenta sus campos mínimos en `SPEC.md`; STC (T2-64) lo publica con al menos esos campos. Las AUV copiadas a mano se cargan por la API.
- Cada AUV queda con número, tren, tipo (absoluta, permisiva, de socorro, de auxilio por cola), SB o puntos de inicio y fin, BV consignados o «NIL», hora de aprobación, confirmación, liberaciones parciales y anulación; una AUV manual sin hora de aprobación queda «no válida»; ninguna AUV se modifica: un cambio es una AUV nueva que anula la anterior (test REQ-TRA-019).
- Un pedido que se superpone con una AUV vigente de otro tren se marca incompatible salvo permisiva en el mismo sentido o de socorro; una AUV cuyo listado de BV no coincide con los vigentes en sus SB (proyección del contrato de boletines de T2-01) se marca para el CT (test REQ-TRA-019). El control es de gestión: la nota lo dice («Interpretación: validar con el asesor»).
- Un bloqueo de protección tiene ramal, km desde y hasta (o SB), origen (Vía y Obras, supervisor del CCT o automático), motivo y hora; mientras está vigente todo pedido de AUV que lo toque queda incompatible y se publica `trafico.bloqueo.vigente` para que STC lo envíe como restricción; solo lo levanta una persona designada, con hora y motivo; si al ponerlo hay una AUV vigente sobre el trecho, la muestra al CT (test REQ-TRA-020).
- **Se aplica el [ADR 0026](../../docs/adr/0026-frontera-con-la-seguridad-vital.md).** Levantar un bloqueo pide dos personas distintas: una declara que el lugar quedó libre u ordena levantarlo, y otra lo ejecuta. Si lo puso el propio controlador o es automático, lo confirma una segunda persona designada. Ponerlo no espera a nadie (tests REQ-TRA-020).
- El bloqueo pide el «Contacto» que necesita el STC (BS 38, ARO, art. 12). Si falta, el bloqueo se pone igual y queda a la vista que falta. Para levantarlo consta el aviso de esa persona, o por qué no se obtuvo (tests).
- Ningún texto dice que la sección quedó «bloqueada» en el STC, ni «vía libre» (test).
- Publica `trafico.auv.registrada` (con los BV consignados), documentado en `SPEC.md`, que usa boletines (T2-73).
- Un informe de posición (T2-12) que cae fuera de la AUV vigente de su circulación a la hora del informe (fuera del trecho entre sus SB de inicio y fin, o sin AUV vigente) se marca para el CT con la AUV que correspondía (test REQ-TRA-013).
- **Designaciones:** esta tarea es la dueña del registro de designaciones de tráfico (controlador de tráfico, supervisor, agente de Vía y Obras, quien escucha grabaciones); T2-18 y T2-24 lo usan y no crean otro. Cada designación tiene usuario, función, línea y vigencia y se audita; crearla, revocarla o cambiar su vigencia exige el rol `concesionario`, y nadie crea, revoca ni cambia la vigencia de una designación propia (403). El caso de uso la exige además de `exigir`; no se agregan roles a `plataforma/identidad`. Tests de 403 para un operador, para un subcontratista, para la autodesignación, para la autorrevocación y para el cambio de vigencia propio.
- Poner y levantar un bloqueo de protección y cargar una AUV manual exigen una designación vigente de controlador de tráfico en la línea; sin ella, 403 (test REQ-TRA-019, test REQ-TRA-020). Las transiciones a «con AUV», «en marcha», «cerrada» y «cancelada» que no llegan del STC (T2-05) pasan a exigir también esa designación (test).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** crear, revocar o cambiar la vigencia de una designación, cargar una AUV manual y poner o levantar un bloqueo exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`, y las tres últimas además la designación vigente de controlador de tráfico; son acciones únicas de la concesión, así que un subcontratista también recibe 403; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador con la línea en su alcance recibe 403 (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-TRA-019 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-020 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-013 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 9.2.5 y 9.3.1; ARO (STC) de los boletines de servicio 38, 137 y 230; RO arts. 103 y 142
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)
- [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) (contrato de eventos fijado por el consumidor y designaciones por módulo)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): pasa a ser la dueña de las designaciones de tráfico (decisión 5 de T0-31), exige controlador designado para bloqueos, AUV manuales y las transiciones de T2-05, y cierra REQ-TRA-013 con la marca fuera de la AUV vigente que T2-12 no podía hacer.
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): nadie crea, revoca ni cambia la vigencia de una designación propia (tests de 403 para autodesignación, autorrevocación y cambio de vigencia propio); se enlaza el ADR 0012.
- Ajustada por la sesión de revisión al partir T2-05, 2026-12-30: el contrato de los eventos del STC que cambian una circulación se fija acá y en T2-12.
- Ajustada el 2026-12-31 por [T2-123](T2-123-plan-la-frontera-con-la-seguridad-vital-y-seguimientos.md): suma los criterios del [ADR 0026](../../docs/adr/0026-frontera-con-la-seguridad-vital.md) y pasa a sensible, prioridad alta. Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
