---
id: T2-07
titulo: Acceso: criterios de asignación versionados, publicación simultánea y sin información privilegiada para vinculados
etapa: 2
modulo: modulos/acceso
estado: lista
depende: []
requisitos: [REQ-ACC-009, REQ-ACC-018, REQ-ACC-019]
requiere_humano: false
---

## Objetivo

Publicar a todos los operadores a la vez, sin costo, el procedimiento, los criterios de asignación, el convenio modelo, la capacidad disponible, las restricciones y la programación, y que ningún usuario de un operador vinculado lea antes lo que no está publicado.

## Criterio de aceptación

- Los criterios de asignación tienen versiones con factores, pesos y fecha y hora de publicación; una versión publicada no se modifica (test REQ-ACC-009). La asignación que los usa es T2-14.
- Cada publicación tiene una sola fecha y hora y queda disponible para todos los operadores registrados en ese mismo instante, con constancia; no exige convenio ni tiene costo (test REQ-ACC-018). La publicación en la web es de WEB.
- Se trata como vinculado todo usuario designado como vinculado y todo usuario cuya empresa sea una empresa operadora vinculada vigente en la línea, incluido el personal del concesionario designado para su operación propia (designación del módulo, con línea y vigencia, auditada; nota «Interpretación: validar con el asesor»). Cada designación y cada revocación publican `acceso.vinculado.designado` y `acceso.vinculado.revocado` (usuario, operador_empresa_id, linea, vigente_desde, vigente_hasta), documentados en `SPEC.md` (test REQ-ACC-019).
- Las empresas operadoras vinculadas salen de la marca de vinculación de T1-59, sin un segundo registro: `acceso.operador.vinculado` (operador_empresa_id, linea, vigente_desde, vigente_hasta; al quitarse la marca fija `vigente_hasta`) se publica en el alta de un operador con marca «vinculado», en cada cambio de la marca y, una sola vez al desplegar esta tarea, por cada operador vinculado ya registrado (migración o tarea idempotente que publica desde las vinculaciones vigentes) (tests: un operador dado de alta como vinculado y nunca cambiado, y uno registrado antes de esta tarea, quedan proyectados como vinculados en tráfico). La empresa concesionaria queda fuera de la regla por empresa aunque su marca sea «vinculado»: para su personal vale solo la designación (REQ-ACC-019 alcanza al personal asignado a la operación propia, no a toda la empresa) (test). Registra cada publicación oficial de capacidad o programación y publica `acceso.publicacion.realizada` (publicacion_id; tipo: capacidad o programacion; linea; alcance: período publicado, desde y hasta; publicada_en con fecha y hora). Un dato está cubierto por una publicación si es de su tipo y línea, cae en su período y existía al publicarse (creado o versionado antes de `publicada_en`); lo creado o cambiado después queda no publicado hasta la siguiente. Registrar una publicación y cambiar la marca de vinculación exigen `concesionario` y un usuario con designación vigente de vinculado recibe 403 (test). Los eventos quedan documentados en `SPEC.md` (test REQ-ACC-019).
- En acceso se rechaza lo de acceso: el intento de un vinculado de leer información de este módulo todavía no publicada (criterios de asignación, capacidad disponible y lo demás que publica acceso) se rechaza y queda auditado con `auditarConsulta` de `@crm/auditoria` (test REQ-ACC-019). Tráfico (T2-20, capacidad y programación) y boletines (T2-81, restricciones futuras) aplican la misma regla en sus lecturas, proyectando `acceso.vinculado.designado`, `acceso.vinculado.revocado` y `acceso.operador.vinculado`; tráfico además proyecta `acceso.publicacion.realizada` con la regla de cobertura de arriba, y boletines da por publicada una restricción cuando su aviso ya se comunicó con constancia a los operadores (REQ-BOL-023 y 024).
- El informe de accesos de usuarios vinculados antes de cada publicación se arma leyendo las consultas auditadas (`auditarConsulta`) de todos los módulos: dice quién vio qué y cuándo, y sale vacío o con alerta (test REQ-ACC-019). Las publicaciones son las de `acceso.publicacion.realizada` y las restricciones publicadas por boletines (`boletines.restriccion.publicada` de T2-81, que acceso proyecta por nombre con esquema propio: restriccion_id, linea, publicada_en); como T2-81 requiere a una persona, el contrato lo fija acá el consumidor (ADR 0012) y el informe de restricciones se prueba con eventos de prueba de esa forma (test REQ-ACC-019: un vinculado con una consulta auditada antes de la publicación de una restricción hace salir el informe con alerta).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** crear, publicar o reemplazar una versión de los criterios de asignación, hacer una publicación y crear, revocar o cambiar la vigencia de la designación de un usuario como vinculado exigen, en el caso de uso, el rol `concesionario` en `usuario.roles` (como T1-80); `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe. Cambiar la marca de vinculación de un operador (T1-59) también exige el rol `concesionario`. Un operador o un subcontratista con la línea en su alcance recibe 403; nadie crea, revoca ni cambia la vigencia de una designación propia (403), y un usuario con una designación vigente de vinculado no puede gestionar designaciones de vinculados (403) (tests del operador, del subcontratista, de la autodesignación, de la autorrevocación, del cambio de vigencia propio y del vinculado que gestiona designaciones).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Deja REQ-ACC-009 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-14.
- Pasa REQ-ACC-018 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-ACC-019 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-81.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.3.4 y 7.2.4; técnico 5.4 a 5.6; anexo IV 5.2
- [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) (designaciones por módulo)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): REQ-ACC-019 queda en curso porque la capacidad, la programación y las restricciones no publicadas se leen en tráfico y boletines; acceso publica los eventos de designación de vinculados, arma el informe desde las consultas auditadas y lo cierra T2-81.
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): nadie crea, revoca ni cambia la vigencia de una designación propia y un vinculado designado no gestiona designaciones de vinculados (tests de 403); registra y publica `acceso.operador.vinculado` y `acceso.publicacion.realizada` para que tráfico (T2-20) y boletines (T2-81) traten como vinculado a todo usuario de una empresa vinculada y sepan qué está publicado; se enlaza el ADR 0012.
- Ajustada en la revisión final del último commit de la PR #53 (2026-11-28, sesión de revisión): `acceso.operador.vinculado` se publica también en el alta con marca «vinculado» y una vez por cada vinculado ya registrado (sin eso, los existentes y los dados de alta así quedaban fuera de la regla en tráfico y boletines; hallazgo alto confirmado por dos refutadores); el informe de accesos cubre también las restricciones publicadas por boletines (contrato `boletines.restriccion.publicada` fijado acá); la separación de funciones habla de la marca de T1-59.
