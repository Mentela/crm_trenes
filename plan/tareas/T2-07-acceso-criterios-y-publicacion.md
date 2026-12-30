---
id: T2-07
titulo: Acceso: criterios de asignación versionados
etapa: 2
modulo: modulos/acceso
estado: hecha
depende: []
requisitos: [REQ-ACC-009, REQ-ACC-018, REQ-ACC-019]
requiere_humano: true
---

## Objetivo

Publicar a todos los operadores a la vez los criterios con los que se asignan las ventanas, con sus versiones, y que nadie los lea antes de su publicación.

## Criterio de aceptación

- Los criterios de asignación tienen versiones con factores, pesos y fecha y hora de publicación. Una versión publicada no se modifica: lo rechaza la base (test REQ-ACC-009). La asignación que los usa es T2-14.
- Cada publicación queda disponible para todos los operadores registrados en el mismo instante, con su constancia y sin costo (test REQ-ACC-018). El evento de la publicación no lleva factores ni pesos.
- **Un borrador lo lee solo** quien tiene el rol `concesionario`, es de la empresa concesionaria y la tiene en su alcance. El resto recibe 404 por id y no lo ve en el listado (tests con un operador, un subcontratista, la CNRT y un `concesionario` de otra empresa). Copiar `leerVersion` no alcanza: no mira la empresa.
- Cada lectura de un borrador, y cada intento rechazado, se audita con `auditarConsulta` y estos campos: empresa, línea, tipo de dato, período, versión, si estaba publicado y resultado (permitida o rechazada). Los fija el ADR de [T2-94](T2-94-auditoria-adr-de-la-lectura-de-consultas-de-varios-modulos.md); si cambian, se ajustan en su PR (test que busca el registro en la base).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** crear, publicar o reemplazar una versión exige, en el caso de uso, el rol `concesionario` en `usuario.roles`. Un operador o un subcontratista con la línea en su alcance recibe 403 (tests).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Deja REQ-ACC-009 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-14.
- Deja en `Estado: en-curso`, con sus tests nombrándolos, REQ-ACC-018 (la publicación simultánea de los criterios; lo pasa a `hecho` T2-97) y REQ-ACC-019 (nadie ajeno lee un borrador; lo pasa a `hecho` T2-81).

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.3.4 y 7.2.4; técnico 5.4 a 5.6; anexo IV 5.2
- [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) (designaciones por módulo)

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Partida en cinco por la sesión de revisión, 2026-12-30: siguen [T2-92](T2-92-acceso-prioridad-alta-empresas-y-usuarios-vinculados.md), [T2-93](T2-93-acceso-publicaciones-y-rubros-del-articulo-5.md), [T2-95](T2-95-auditoria-leer-las-consultas-de-varios-modulos.md) y [T2-96](T2-96-acceso-informe-de-accesos-de-vinculados.md). Las notas que siguen hablan de la tarea entera.
- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): REQ-ACC-019 queda en curso porque la capacidad, la programación y las restricciones no publicadas se leen en tráfico y boletines; acceso publica los eventos de designación de vinculados, arma el informe desde las consultas auditadas y lo cierra T2-81.
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): nadie crea, revoca ni cambia la vigencia de una designación propia y un vinculado designado no gestiona designaciones de vinculados (tests de 403); registra y publica `acceso.operador.vinculado` y `acceso.publicacion.realizada` para que tráfico (T2-20) y boletines (T2-81) traten como vinculado a todo usuario de una empresa vinculada y sepan qué está publicado; se enlaza el ADR 0012.
- Ajustada en la revisión final del último commit de la PR #53 (2026-11-28, sesión de revisión): `acceso.operador.vinculado` se publica también en el alta con marca «vinculado» y una vez por cada vinculado ya registrado (sin eso, los existentes y los dados de alta así quedaban fuera de la regla en tráfico y boletines; hallazgo alto confirmado por dos refutadores); el informe de accesos cubre también las restricciones publicadas por boletines (contrato `boletines.restriccion.publicada` fijado acá); la separación de funciones habla de la marca de T1-59.
- **Hecha (2026-12-30).** Los criterios de asignación tienen versiones en `acceso.criterios` (migración 0006) y cuatro rutas en `/acceso/criterios-de-asignacion`: listar, cargar un borrador, leer y publicar.
  - **Contenido:** los cinco factores del contrato 7.2.3.3, cada uno con un peso entero desde 1 y cómo se mide. Los pesos suman 100. El pliego nombra los factores y no fija pesos: «Interpretación: validar con el asesor».
  - **Sin edición:** el contenido no cambia nunca, tampoco en borrador; un cambio es otra versión. Publicada, la base rechaza todo UPDATE, también de la dueña. Por eso «reemplazada» se calcula al leer.
  - **Publicación:** la hora la pone el sistema, no se programa. Deja una constancia por operador registrado y línea, y una clave foránea impide que lleve otro instante. El alta sin confirmar de la concesionaria no cuenta como operador registrado. No se publica una versión con un número anterior al de la última publicada (409). La publicación espera a las altas y a las confirmaciones de operadores en curso, y las que llegan después la esperan a ella: a nadie registrado antes de esa hora le falta la constancia.
  - **Constancias:** quien puede publicar las ve todas, aunque su alcance no nombre a los operadores, y todas van en la auditoría de la publicación. Un operador ve solo la suya.
  - **Exportación:** la medición de cada factor es texto libre y un borrador que no se publica no se borra, así que la columna `factores` está marcada `reservado`. La marca es de la columna entera: una exportación sin los reservados tampoco lleva los factores ni los pesos de una versión publicada. Se leen por la API o en la exportación con los reservados.
  - **Borradores:** los lee solo el rol `concesionario` de la empresa concesionaria con ella en su alcance, sin restricción de línea ni ramal, porque los criterios son de toda la concesión.
  - **Auditoría:** se confirma antes de responder. Si falla, la respuesta es un 500 sin el contenido. Línea y período van en `null`: los criterios no los tienen. En el listado queda un registro por cada borrador mostrado. Pedir `estado=borrador` sin poder leerlos queda como rechazado; el listado común, no. Un intento de publicar un borrador ajeno queda con la acción `publicar-rechazado`.
  - **No queda auditado por el módulo:** un id que no existe, y lo que rechaza antes el permiso de la ruta (la CNRT al escribir).
  - **Quién la cargó y quién la publicó** se muestra solo a quien gestiona los criterios.
  - **Para T2-14:** la hora de publicación se toma un instante antes de confirmar la transacción. Una solicitud recibida en ese intervalo tiene que compararse por `publicada_en`, sin suponer que el operador ya la veía.
- **Tests existentes que cambiaron,** todos para sumar lo nuevo y ninguno pide menos:
  - `src/http/plugin.test.ts` exigía la lista exacta de 27 rutas del módulo; exige esa misma lista más las 4 nuevas.
  - `src/http/textosNoAdmitidos.test.ts` exigía que sus casos fueran los de los esquemas del módulo; exige lo mismo, con los casos de las 4 rutas.
  - `src/http/auditoriaSinTextos.test.ts` suma dos campos a los que tienen que llevar su ayuda en el OpenAPI.
  - `src/db/textosDeLaAuditoria.test.ts` exigía la lista exacta de 15 columnas marcadas `reservado`; exige esa misma lista más `criterios.factores`.
- **Revisión de la PR:** pidió no integrarla antes que la partición (T1-631, PR #626), porque el resto de la tarea se perdía. Se trajo `desarrollo` con la partición y se cubrió lo que faltaba de la tarea recortada: los tests nombran REQ-ACC-018 y REQ-ACC-019, y uno nuevo prueba que los operadores reciben lo mismo sin solicitud, convenio ni pago.
- **Campos de la auditoría:** son los de esta tarea. El ADR que propone T2-94 todavía no está decidido y puede cambiarlos. Lo ya registrado no se corrige, así que conviene no cargar criterios reales antes de esa decisión.
- **Segunda ronda de revisión (2026-12-30):** se corrigieron las constancias filtradas en la auditoría y en la respuesta, la medición que salía en la exportación sin los reservados, y la carrera entre el alta de un operador y la publicación. Cada una tiene su test, visto en rojo antes. El comentario del código y `SPEC.md` ya no dicen que los campos de la auditoría los fija el ADR de T2-94: son los que pide esta tarea, y el ADR 0025, en Propuesta, puede cambiarlos antes de producción.
- **Queda para el ADR de T2-94:** cada lectura rechazada de un borrador suma un registro a la cadena de auditoría, sin límite ni agrupación, y cualquier usuario autenticado puede provocarlo. El listado permitido suma uno por cada borrador mostrado. No se cambió acá: la auditoría de cada intento la pide esta tarea, y cómo limitar ese crecimiento lo trata el ADR.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** el concesionario carga los criterios con los que se van a asignar las ventanas y los publica para todos los operadores en un mismo instante, con una constancia para cada uno. La prueba completa de a quiénes llegó queda en la auditoría. Antes de publicarse los ve solo el concesionario, y cada vez que alguien los lee, o lo intenta, queda registrado. Una versión publicada ya no se puede cambiar.
- **Por qué es sensible:** ningún operador vinculado puede recibir información privilegiada antes de su publicación (contrato 7.2.10.2), y los criterios tienen que estar publicados antes de aplicarse (contrato 7.2.3.3; anexo IV 5.2: 5.000 UP por infracción).
- **Qué mirar:** ¿está bien que los cinco factores del contrato pesen siempre algo y que los pesos sumen 100? El pliego no lo dice. ¿Está bien que un empleado del concesionario limitado a una sola línea no vea los borradores? Hoy todavía puede verlos un usuario del concesionario designado como vinculado: esa regla la agrega T2-92. Además, los campos que guarda cada lectura pueden cambiar con el ADR de T2-94, y lo ya registrado no se corrige. Conviene no cargar criterios reales antes de las dos. ¿Está bien que una exportación sin los datos reservados no lleve los factores ni los pesos, ni siquiera los ya publicados? Es lo más cuidadoso, porque la medición es texto libre y puede nombrar a una persona.
- **Si está mal:** la regla de los pesos se cambia con una migración y en `src/dominio/criterios.ts`; lo ya publicado queda como está y se corrige con otra versión. Si alguien leyó un borrador que no debía, la lectura no se deshace, pero la auditoría dice quién y cuándo.
