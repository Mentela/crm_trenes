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
- Se trata como vinculado todo usuario que actúa por un operador vinculado, incluido el personal del concesionario designado para su operación propia (designación del módulo, auditada; nota «Interpretación: validar con el asesor»). Su intento de leer capacidad, programación o restricciones no publicadas se rechaza y queda en la auditoría (test REQ-ACC-019).
- El registro de accesos a información no publicada dice quién la vio y cuándo, y el informe de accesos de usuarios vinculados antes de cada publicación sale vacío o con alerta (test REQ-ACC-019).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** crear, publicar o reemplazar una versión de los criterios de asignación, hacer una publicación y designar a un usuario como vinculado exigen, en el caso de uso, el rol `concesionario` en `usuario.roles` (como T1-80); `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe. Un operador o un subcontratista con la línea en su alcance recibe 403 (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Deja REQ-ACC-009 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-14.
- Pasa REQ-ACC-018 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-019 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.3.4 y 7.2.4; técnico 5.4 a 5.6; anexo IV 5.2

## Notas

- Creada por T0-31 (planificación de la etapa 2).
