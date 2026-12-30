---
id: T2-20
titulo: Tráfico: programa diario, detalle de trenes a circular por estación, trenes no programados y zorras
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-09, T2-15, T2-18, T2-92, T2-93, T2-95]
requisitos: [REQ-TRA-008, REQ-TRA-009, REQ-ACC-019]
requiere_humano: false
---

## Objetivo

Generar el programa del día desde los surcos vigentes, los planes de carga de acceso y los trenes adicionales, emitir el detalle de trenes a circular por estación y tratar los trenes no programados y las zorras.

## Criterio de aceptación

- Se suscribe por nombre a `acceso.plan-de-carga.aprobado` (T2-15) con esquema propio (lector tolerante, ADR 0009 §3). El programa del día se genera desde los surcos vigentes, los planes de carga y los trenes adicionales aprobados (test REQ-TRA-008).
- El detalle de trenes a circular de cada estación tiene todos los campos del formulario y se emite a la hora fijada para esa estación; un cambio posterior crea una versión nueva y notifica solo a las estaciones afectadas; el programa de operativo, el aviso de llegada y la orden de salida se emiten desde el programa con número y hora (test REQ-TRA-008).
- Publica `trafico.programa.emitido` (recurso, línea, día, versión, trenes con operador, recorrido y horario), `trafico.detalle-por-estacion.emitido` (recurso, versión, línea, período, que es el día, y estación) en cada versión del detalle, y `trafico.tren.programado` / `trafico.tren.cancelado`, documentados en `SPEC.md`, que usan boletines (T2-77), STC (T2-67) y acceso (T2-93).
- Un pedido de entrada de un tren no programado crea una circulación «no programada» con el tipo que declara; si su recorrido y su hora se cruzan con el detalle declarado de una zorra, publica `trafico.zorra.requiere-boletin` y no deja pasar la circulación a «lista para partir» hasta recibir `boletines.boletin-de-via.emitido` que la cubra (por nombre con esquema propio, lector tolerante, ADR 0009 §3: campos mínimos `boletin`, `linea`, `ramal`, `kmDesde`, `kmHasta`, `rigeDesde`, `motivo` y `origenId`, documentados en `SPEC.md`; boletines, T2-72 y T2-79, lo publica con al menos esos campos) (test REQ-TRA-009).
- Un encarrilamiento de zorra declarado a menos de 10 minutos de la hora de pasada de un tren por ese punto se rechaza con el tren que lo impide (test REQ-TRA-009).
- Se suscribe por nombre con esquema propio (lector tolerante, ADR 0009 §3) a los eventos de acceso (T2-92 y T2-93) y los proyecta: `acceso.vinculado.designado` y `acceso.vinculado.revocado` (usuario, `operadorEmpresaId`, línea, `vigenteDesde`, `vigenteHasta`), `acceso.operador.vinculado` (`operadorEmpresaId`, línea, `vigenteDesde`, `vigenteHasta`, `esLaConcesionaria`, también en su baja) y `acceso.publicacion.realizada` (`publicacionId`; tipo: capacidad o programación; línea; período publicado; fecha y hora; y `cubre`, la lista de `recurso` y `version`). Trata como vinculado a todo usuario designado y a todo usuario cuya empresa sea una vinculada vigente en la línea, salvo la empresa concesionaria, para la que vale solo la designación.
- **Un dato está publicado solo si `cubre` nombra su recurso y su versión.** Mientras no se sepa, no está publicado. A un vinculado se le sirve la última versión publicada. Las ventanas de trabajo aprobadas (T2-18) cuentan como tipo capacidad; las restricciones futuras se leen solo en boletines (T2-81), no en tráfico.
- **Leer algo no publicado da 404,** igual que si no existiera, y queda registrado con `auditarConsultaNoPublicada`: capacidad (T2-18), programación (programa del día, sus versiones y el detalle por estación) y, si T2-18 las expone, ventanas de trabajo. Vale para un vinculado y para un operador que no lo es (tests REQ-ACC-019: un programa versionado después de la última publicación, y un usuario `operador` de la empresa vinculada, sin designación). También se registran, con la misma función, las lecturas permitidas de algo no publicado y lo publicado que recibe un vinculado, con su `publicacionId`: con eso se arma el informe de T2-96.
- **Con la auditoría ocupada,** un controlador de la concesionaria sin designación de vinculado recibe el programa en curso y queda en el log; uno designado que pide el publicado recibe 503. Un programa futuro sin publicar da 503 al primero y el 404 de siempre al designado (tests).
- Lo publicado también pasa por `exigir` y `filtroDeAlcance` antes de entregarse o registrarse: un subcontratista de un ramal que pide por id el programa publicado de otra línea recibe 404, sin registro, y un vinculado fuera de su alcance también. Pedir por id un programa ya reemplazado por otro publicado da 404 a un operador (tests).
- **El programa en curso tiene su propia ruta,** sin otros días. Su lectura usa una reserva propia y chica de conexiones, aparte del pool común (test: con la cabeza tomada y 10 escrituras auditadas esperando, el programa sale). La reserva la crea `apps/api` y tráfico la recibe: si no entra en esta tarea, esa parte va en una de conexión, antes de producción. No alcanza a un subcontratista, porque sus ramales se leen antes, por el pool común: si no se pudieron leer, no recibe el programa, y el test deja dicho qué recibe, según T1-639: 503 si Lorenzo la aprueba, o el 404 de hoy si no.
- `trafico.programa.emitido` y `trafico.detalle-por-estacion.emitido` informan su `recurso` y su número de versión, con línea y período: con eso acceso los publica (T2-93). Otro dato de programación que se pueda publicar lleva lo mismo (tests). El listado más grande, con todos sus ramales, entra en un registro de auditoría (test de punta a punta).
- Cancelar un tren desde el programa pasa su circulación a «cancelada» por la máquina de estados de T2-05 (publica `trafico.tren.cancelado`) y exige la designación vigente de controlador de tráfico en la línea, del registro de T2-13 (ancestro por T2-18); sin ella, 403 (test).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** generar o versionar el programa del día, aprobar un tren adicional, emitir el detalle por estación, el programa de operativo, el aviso de llegada y la orden de salida, admitir un tren no programado y cancelar un tren exigen, en el caso de uso, el rol `concesionario` en `usuario.roles` (cancelar, además, la designación vigente de controlador de tráfico de T2-13); `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador o un subcontratista con la línea en su alcance recibe 403 (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-TRA-008 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-009 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-ACC-019 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-81.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 3.1 y 9.2; RO de San Martín y Urquiza arts. 40 a 43
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)
- [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) (contrato de eventos fijado por el consumidor)
- [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md) (qué se registra de cada consulta y qué se contesta)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): proyecta los vinculados de T2-07 y rechaza con `auditarConsulta` las lecturas de capacidad y programación no publicadas (REQ-ACC-019, lo cierra T2-81); no se agrega T2-07 a depende porque ya es ancestro por T2-18 y T2-14.
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): proyecta también `acceso.operador.vinculado` y `acceso.publicacion.realizada` de T2-07: es vinculado todo usuario de una empresa vinculada vigente y es no publicado lo que no cubre una publicación, con las ventanas de trabajo y restricciones futuras de T2-18 si las expone; cancelar un tren pasa la circulación a «cancelada» por la máquina de estados de T2-05 y exige controlador designado (T2-13 ya es ancestro por T2-18); se enlaza el ADR 0012.
- Ajustada en la revisión final del último commit de la PR #53 (2026-11-28, sesión de revisión): un vinculado recibe la última versión cubierta por una publicación (403 auditado para lo posterior), las ventanas de trabajo cuentan como capacidad y las restricciones futuras se leen solo en boletines.
- Ajustada por la sesión de revisión al partir T2-07, 2026-12-30: suma T2-92 y T2-93, que publican los eventos que proyecta. Los campos van en camelCase, y `acceso.operador.vinculado` trae `esLaConcesionaria` para dejarla fuera de la regla por empresa. Que un operador vinculado quede proyectado se prueba acá.
- Ajustada el 2026-12-30 por [T2-99](T2-99-plan-ajustar-las-tareas-por-el-adr-0025.md), por el [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md), ya aceptado: manda sobre las notas anteriores. Donde dicen 403 a un vinculado que lee, ahora es 404; donde dicen `auditarConsulta`, `auditarConsultaNoPublicada`; y publicado es lo que nombra una publicación, no lo que cae en su período. Cada versión del detalle por estación tiene su evento. Suma T2-95 y [T1-639](T1-639-identidad-prioridad-alta-503-si-no-se-pudo-leer-el-alcance-de-un-subcontratista.md). Si Lorenzo deja el ADR 0009 como está, T1-639 se cierra sin cambios y vale el 404.
