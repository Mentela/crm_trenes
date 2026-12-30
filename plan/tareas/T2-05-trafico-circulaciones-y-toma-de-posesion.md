---
id: T2-05
titulo: Tráfico: circulaciones con una máquina de estados única y sus fuentes
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T1-388, T2-87]
requisitos: [REQ-TRA-004, REQ-TRA-036, REQ-TRA-001]
requiere_humano: false
---

## Objetivo

La base del sistema de tráfico: cada circulación sigue la misma máquina de estados en las tres líneas, cada transición guarda su fuente, y nada anterior a la toma de posesión queda como propio.

## Criterio de aceptación

- **La toma de posesión de cada línea ya está** ([T2-87](T2-87-trafico-prioridad-alta-toma-de-posesion-por-linea.md)). Cada circulación mira solo esa fila, nunca el acta. Se compara la hora **del hecho**, no la de carga.
- **Entre la toma y la confirmación del acta ya circulan trenes** (técnico 9.1.3). Lo que llega antes de fijar la hora, del STC o a mano, se guarda «pendiente de la toma de posesión», con la hora del hecho y la de carga: no se rechaza ni se pierde. Al fijarla pasa a propia si el hecho es posterior. «Programada» se admite antes del acta; las transiciones reales no valen como propias hasta entonces. Con test de cada caso.
- Cambiar la hora de la toma da 409 si alguna circulación propia queda antes del instante nuevo (test).
- Guarda las dos horas de cada dato externo, la de origen y la de recepción, desde su primera migración. La marca de desfase y el listado son de [T2-88](T2-88-trafico-hora-oficial-y-desfases.md).
- El evento del STC todavía no está definido: el caso de uso recibe el canal como parámetro interno, y el contrato lo fijan T2-12 y T2-13.
- Las rutas nuevas se montan solo si el plugin recibe el puerto de la toma de posesión, y no se toca `apps/api`. Cada colección con escrituras por id tiene su GET por id con `linea`.
- Toda circulación sigue la máquina de estados programada, alistada, lista para partir, con AUV, en marcha, arribada, cerrada o cancelada, definida como función pura en `src/dominio/`; una transición no permitida se rechaza con el motivo (test REQ-TRA-004).
- Cada transición guarda quién, cuándo y desde qué fuente (STC, operador, CCT, carga manual), se audita y publica `trafico.circulacion.transicion` documentado en `SPEC.md` (test REQ-TRA-004).
- La fuente de cada transición se deriva del canal autenticado (suscriptor de eventos del STC, ruta del operador, carga manual del CCT), nunca del cuerpo: un cuerpo que declara otra fuente no la cambia (test REQ-TRA-004). La ruta de carga manual (CCT) exige el rol `concesionario`: un operador o un subcontratista recibe 403 (test). Un usuario con rol `operador` en `usuario.roles` solo informa sobre circulaciones cuyo `operador_empresa_id` es su empresa, por cualquier ruta (test con dos operadores).
- Las transiciones a «con AUV», «en marcha», «cerrada» y «cancelada» solo llegan del STC o de un controlador de tráfico designado; como el registro de designaciones llega en T2-13, acá el caso de uso exige el rol `concesionario` y T2-13 agrega la designación vigente. Un operador que las pide recibe 403 (test REQ-TRA-004).
- Toda hora se toma del reloj inyectable y se muestra en la hora oficial argentina.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** las transiciones a «con AUV», «en marcha», «cerrada» y «cancelada» que no llegan del STC exigen, en el caso de uso, el rol `concesionario` en `usuario.roles` (T2-13 agrega la designación vigente de controlador de tráfico); son acciones únicas de la concesión, así que un subcontratista también recibe 403; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador con la línea en su alcance recibe 403 (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-TRA-004 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-TRA-036 en `Estado: en-curso`, con el test de las dos horas guardadas: lo pasa a `hecho` T2-88.
- Deja REQ-TRA-001 en `Estado: en-curso`: lo pasa a `hecho` T2-28.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 9.1.1 a 9.1.3 y 9.2; contrato 4.1.1 inc. 21, 5.3.1 inc. 3 y 7.1.1

## Notas

- Partida en tres por la sesión de revisión, 2026-12-30: la toma de posesión es [T2-87](T2-87-trafico-prioridad-alta-toma-de-posesion-por-linea.md) y la hora oficial, [T2-88](T2-88-trafico-hora-oficial-y-desfases.md). Los primeros seis criterios mandan sobre los demás.
- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): la fuente de la transición sale del canal autenticado, las transiciones con AUV, en marcha, cerrada y cancelada y la TdP exigen `concesionario` (T2-13 suma la designación) y se agrega la separación de funciones, para que el operador no declare fuentes ni estados que no le tocan.
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): la ruta de carga manual (CCT) exige el rol `concesionario` (403 al operador y al subcontratista) y un usuario con rol `operador` solo informa sobre sus circulaciones por cualquier ruta.
