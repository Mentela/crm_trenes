---
id: T2-16
titulo: Acceso: convenios de pasajeros del anexo 4 con renovación, diagramas versionados y servicios de excepción
etapa: 2
modulo: modulos/acceso
estado: lista
depende: []
requisitos: [REQ-ACC-006, REQ-ACC-031]
requiere_humano: false
---

## Objetivo

Registrar los convenios de pasajeros del anexo 4 de los PBCP con sus diagramas, plazos y renovaciones, y marcar los cambios y servicios de excepción pedidos fuera de término. La prioridad de pasajeros en un conflicto de capacidad es T2-37.

## Criterio de aceptación

- El registro carga los convenios de pasajeros del anexo 4 (datos públicos del pliego, en fixtures; la carga en producción es un paso operativo aparte) con partes, tramos por ramal y km, plazo, renovación y causales de caducidad; avisa 60 días antes de cada fecha de renovación con `@crm/plazos` (test REQ-ACC-006).
- Si un convenio lo opera un tercero, ese operador se registra con los datos que exige el convenio y entra en la fiscalización (T2-17) (test REQ-ACC-006).
- El diagrama de cada convenio tiene versiones con fecha de vigencia; un cambio sin acuerdo escrito o pedido con menos anticipación que la de su convenio queda «fuera de término»; un servicio de excepción pedido con menos de 48 horas queda igual marcado (test REQ-ACC-031; la lectura de las 48 h como previas lleva la nota «Interpretación: validar con el asesor»).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** cargar o modificar un convenio de pasajeros, registrar su renovación o su caducidad, crear una versión del diagrama y registrar el acuerdo escrito exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-80). El operador de pasajeros lee sus convenios y pide cambios y servicios de excepción; si registra un convenio o una versión del diagrama recibe 403 (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Deja REQ-ACC-006 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-37.
- Deja REQ-ACC-031 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-37.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.1 y 7.2.2; convenios de pasajeros del anexo 4 de los PBCP; circular 5

## Notas

- Creada por T0-31 (planificación de la etapa 2).
