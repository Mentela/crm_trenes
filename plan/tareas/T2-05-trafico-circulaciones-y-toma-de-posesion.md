---
id: T2-05
titulo: Tráfico: circulaciones con una máquina de estados única, fuentes, hora oficial y toma de posesión por línea
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T1-388]
requisitos: [REQ-TRA-004, REQ-TRA-036, REQ-TRA-001]
requiere_humano: false
---

## Objetivo

La base del sistema de tráfico: cada circulación sigue la misma máquina de estados en las tres líneas, cada transición guarda su fuente, toda hora es la oficial y cada línea tiene su instante de toma de posesión, antes del cual no se registra ninguna circulación como propia.

## Criterio de aceptación

- **Manda el acta confirmada de red.** La toma de posesión ya está en la configuración (`CONCESION_TOMA_DE_POSESION`), en la decisión de tráfico y en el acta. No se agrega un cuarto dato suelto: tráfico proyecta el evento `red-ferroviaria.inventario-de-inicio-congelado` y suma solo la hora. Sin acta confirmada no se registra ninguna circulación propia. Una fecha distinta de la del acta responde 409. Si el acta se confirmó antes de desplegar tráfico, la toma de posesión se conoce igual. Con test de cada caso.
- Alcanza con tocar `modulos/trafico`. Si no cierra, se le propone a la sesión de revisión antes de escribir código.

- Toda circulación sigue la máquina de estados programada, alistada, lista para partir, con AUV, en marcha, arribada, cerrada o cancelada, definida como función pura en `src/dominio/`; una transición no permitida se rechaza con el motivo (test REQ-TRA-004).
- Cada transición guarda quién, cuándo y desde qué fuente (STC, operador, CCT, carga manual), se audita y publica `trafico.circulacion.transicion` documentado en `SPEC.md` (test REQ-TRA-004).
- La fuente de cada transición se deriva del canal autenticado (suscriptor de eventos del STC, ruta del operador, carga manual del CCT), nunca del cuerpo: un cuerpo que declara otra fuente no la cambia (test REQ-TRA-004). La ruta de carga manual (CCT) exige el rol `concesionario`: un operador o un subcontratista recibe 403 (test). Un usuario con rol `operador` en `usuario.roles` solo informa sobre circulaciones cuyo `operador_empresa_id` es su empresa, por cualquier ruta (test con dos operadores).
- Las transiciones a «con AUV», «en marcha», «cerrada» y «cancelada» solo llegan del STC o de un controlador de tráfico designado; como el registro de designaciones llega en T2-13, acá el caso de uso exige el rol `concesionario` y T2-13 agrega la designación vigente. Un operador que las pide recibe 403 (test REQ-TRA-004).
- Toda hora se toma del reloj inyectable y se muestra en la hora oficial argentina; un dato externo cuya hora difiere en más de 30 segundos de la de recepción queda marcado con la diferencia y se guardan las dos horas; el listado de fuentes con desfase sale por día (test REQ-TRA-036).
- Cada línea tiene su fecha y hora de TdP; fijarla o cambiarla exige el rol `concesionario` (un subcontratista o un operador recibe 403, test); antes de ese instante no se puede registrar ninguna circulación como propia (test REQ-TRA-001). La salud del módulo por línea se completa en T2-28.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** fijar o cambiar la TdP de una línea y las transiciones a «con AUV», «en marcha», «cerrada» y «cancelada» que no llegan del STC exigen, en el caso de uso, el rol `concesionario` en `usuario.roles` (T2-13 agrega la designación vigente de controlador de tráfico); son acciones únicas de la concesión, así que un subcontratista también recibe 403; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador con la línea en su alcance recibe 403 (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-TRA-004 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-036 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-TRA-001 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-28.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 9.1.1 a 9.1.3 y 9.2; contrato 4.1.1 inc. 21, 5.3.1 inc. 3 y 7.1.1

## Notas

- Puesta al día por la sesión de revisión, 2026-12-29: la tarea era anterior al acta de red. Los dos primeros criterios mandan sobre los demás.
- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): la fuente de la transición sale del canal autenticado, las transiciones con AUV, en marcha, cerrada y cancelada y la TdP exigen `concesionario` (T2-13 suma la designación) y se agrega la separación de funciones, para que el operador no declare fuentes ni estados que no le tocan.
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): la ruta de carga manual (CCT) exige el rol `concesionario` (403 al operador y al subcontratista) y un usuario con rol `operador` solo informa sobre sus circulaciones por cualquier ruta.
