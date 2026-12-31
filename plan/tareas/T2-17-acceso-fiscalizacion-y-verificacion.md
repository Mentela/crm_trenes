---
id: T2-17
titulo: Acceso: fiscalización de operadores, material rodante habilitado y verificación previa con inmovilización
etapa: 2
modulo: modulos/acceso
estado: lista
depende: [T2-119]
requisitos: [REQ-ACC-020, REQ-ACC-021, REQ-ACC-022]
requiere_humano: true
---

## Objetivo

Fiscalizar en forma continua las condiciones de cada operador y su material rodante, y registrar las verificaciones previas a la marcha con su constancia, su reloj y la inmovilización preventiva. Las comunicaciones fehacientes y el informe a la CNRT son T2-56.

## Criterio de aceptación

- Cada operador tiene las seis condiciones, más las acreditaciones adicionales configuradas, con evidencia, vencimiento y responsable; avisa 30 días antes de cada vencimiento (tarea programada); con una condición vencida o sin evidencia pasa a «no apto» y se publica `acceso.operador.aptitud` (operador, apto sí o no, desde, motivo), que usa tráfico (T2-21); volver a «apto» exige la evidencia nueva (test REQ-ACC-020).
- Cada unidad de material rodante de un operador tiene habilitación con vencimiento, certificación técnica, equipos compatibles, tara y la última medición de rueda; una formación con una unidad no habilitada, sin equipo compatible o con rueda bajo el mínimo no puede declararse apta (test REQ-ACC-021).
- La compatibilidad del equipo se toma de STC por nombre con esquema propio (lector tolerante, ADR 0009 §3): `stc.terminal.compatibilidad` (locomotora, operador, identificador, versión, compatible sí o no, última verificación), documentado en `SPEC.md` como evento consumido; STC (T2-66) lo publica con al menos esos campos. Mientras no llegue, la compatibilidad se carga a mano con su evidencia.
- Cada verificación registra formación, operador, lugar por ramal y km, hora y resultado; un incumplimiento genera la constancia con su huella y abre un reloj con el plazo dado al operador; una inmovilización bloquea la formación y publica `acceso.formacion.inmovilizada` para tráfico; levantarla exige registrar la corrección (test REQ-ACC-022).
- **Separación de funciones:** el operador solo adjunta evidencia de sus condiciones y de su material rodante (la empresa sale del usuario autenticado). Aceptar una evidencia, pasar un operador a «apto» o a «no apto», habilitar una unidad de material rodante, registrar una medición de rueda y cargar a mano la compatibilidad del equipo son registros de toda la concesión, sin ramal (`acceso.operador.aptitud` no lleva ramal y T2-21 lo usa en cualquier ramal): exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`, y un subcontratista también recibe 403 (test). Registrar una verificación o una inmovilización, que tienen lugar por ramal y km, exige el rol `concesionario`, o `subcontratista` con ese ramal en su alcance (REQ-ACC-030). Un subcontratista solo levanta una inmovilización que puso su empresa en un ramal de su alcance: la que puso otra empresa le da 403 (test), y la puesta por el concesionario solo la levanta el concesionario (test). `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador con la línea en su alcance recibe 403, también sobre su propia aptitud, su material o su formación (test). Cada registro guarda en `empresa_id` la empresa de quien fiscaliza y en `operador_empresa_id` la del operador (del operador, la unidad o la formación registrados, nunca del cuerpo), por la que el operador ve solo lo suyo (test de integración con dos operadores).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-ACC-020 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-ACC-021 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-56.
- Deja REQ-ACC-022 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-56.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.7 y 7.2.10; técnico 5.6 y 5.7; anexo IV 5.2
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)
- [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) (contrato de eventos fijado por el consumidor)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada el 2026-12-31 por [T2-122](T2-122-plan-partida-de-t2-17-y-seguimientos-de-la-pr-673.md): se parte y queda como la última parte. **Los criterios de las condiciones del operador, su aptitud y el material rodante (REQ-ACC-020 y REQ-ACC-021) se cumplen en [T2-119](T2-119-acceso-condiciones-y-aptitud-de-los-operadores-y-su-material-rodante.md)**, que pasa el 020 a `hecho` y deja el 021 en `en-curso`. Acá queda todo lo de REQ-ACC-022, y además declarar una formación con sus unidades y publicar su tara, que usa T2-31. Guarda la hora de cada inmovilización para que T2-56 mida la demora del informe a la CNRT, que sigue siendo de T2-56.
- **Sensible, prioridad alta, antes de que circule un tren de otro operador.** Al cerrarla lleva la sección «Para la revisión final»: tema 4 (Quién firma y con qué cargo).
- Ajustada en la revisión de la PR #53 (2026-11-27): la separación de funciones vaga se reemplaza por una completa para que el operador solo adjunte evidencia y no acepte, habilite ni levante lo propio.
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): aceptar evidencia, pasar a apto o no apto, habilitar material rodante, medir rueda y cargar la compatibilidad a mano quedan solo para el `concesionario` (también el subcontratista recibe 403), porque son registros de toda la concesión sin ramal; el subcontratista solo registra verificaciones e inmovilizaciones en sus ramales y no levanta la inmovilización que puso otra empresa ni la del concesionario.
- Ajustada el 2026-12-31 por [T2-123](T2-123-plan-la-frontera-con-la-seguridad-vital-y-seguimientos.md): queda marcada como sensible, como ya decía su nota.
