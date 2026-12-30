---
id: T2-07
titulo: Acceso: criterios de asignación versionados
etapa: 2
modulo: modulos/acceso
estado: lista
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
