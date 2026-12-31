---
id: T2-17
titulo: Acceso: fiscalización de operadores, material rodante habilitado y verificación previa con inmovilización
etapa: 2
modulo: modulos/acceso
estado: en-curso
depende: []
requisitos: [REQ-ACC-020, REQ-ACC-021, REQ-ACC-022]
requiere_humano: false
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
- Ajustada en la revisión de la PR #53 (2026-11-27): la separación de funciones vaga se reemplaza por una completa para que el operador solo adjunte evidencia y no acepte, habilite ni levante lo propio.
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): aceptar evidencia, pasar a apto o no apto, habilitar material rodante, medir rueda y cargar la compatibilidad a mano quedan solo para el `concesionario` (también el subcontratista recibe 403), porque son registros de toda la concesión sin ramal; el subcontratista solo registra verificaciones e inmovilizaciones en sus ramales y no levanta la inmovilización que puso otra empresa ni la del concesionario.

### Partida propuesta, sin aprobar (2026-12-31)

**La tarea queda `en-curso` y esta PR no se integra así.** El criterio de REQ-ACC-022 no está cumplido y la partida la decide la sesión de revisión, no esta PR. Con `hecha`, T2-21 quedaba para tomar en el acto y T2-31 apenas cierre T2-30, las dos sin el evento que consumen (reproducido con `tareasListas`). Mientras siga `en-curso`, `pr.mjs` frena la PR. Rama: `tarea/T2-17`.

Para cerrarla, la sesión de revisión tiene que:

1. Aprobar la partida, o rechazarla: entonces REQ-ACC-022 se construye en esta misma tarea.
2. Crear en `plan/tareas/` la tarea propuesta más abajo.
3. Sumarla a `depende` de T2-21 (usa `acceso.formacion.inmovilizada`), T2-31 (usa la tara de la formación declarada) y T2-56 (pasa REQ-ACC-022 a `hecho`), y cambiar en sus criterios de dónde sale cada cosa.
4. Ajustar el título, los requisitos y los criterios de T2-17 a lo que entrega. Acá no se tocaron: el criterio sigue siendo el original.
5. Recién ahí, pasar T2-17 a `hecha`.

No entraba en una PR legible. El código de esta PR cierra las condiciones del operador, su aptitud y el material rodante. **Lo que no está cubierto, y queda para la tarea propuesta abajo:**

- Todo el criterio de REQ-ACC-022: registrar cada verificación previa a la marcha, la constancia con su huella, el reloj con el plazo del operador, la inmovilización, `acceso.formacion.inmovilizada` y el levantamiento. El requisito sigue `pendiente`, sin ningún test que lo nombre.
- De la separación de funciones, la parte del subcontratista en esas verificaciones e inmovilizaciones (REQ-ACC-030).
- La tara de una formación **declarada**: hoy sale la de cada unidad, por evento.

### Lo hecho

- **REQ-ACC-020, `hecho`.** Las seis condiciones del técnico 5.6.3, más las acreditaciones que configure el concesionario, con evidencia, vencimiento y responsable. La aptitud se calcula de las evidencias: nadie la escribe a mano. Al vencer o revocar una pasa a «no apto» y sale `acceso.operador.aptitud`; volver exige una evidencia presentada después de la revocación.
- **REQ-ACC-021, `en-curso`.** Cada unidad con su habilitación, su certificación, su equipo, su tara y su rueda, y si una formación se puede declarar apta. Falta el rechazo por comunicación fehaciente (T2-56).
- **STC.** `stc.terminal.compatibilidad` con esquema propio, documentado en `SPEC.md`. Cuando STC informa, manda sobre lo cargado a mano.
- **Archivos.** Se controlan tipo y tamaño, se anota y confirma la clave, se sube y recién entonces se guarda, como en ambiente (PR #668). Con la auditoría ocupada, 503; el reintento retoma la misma clave y no sube otra copia.
- Migración `0007-fiscalizacion-de-operadores.sql`: nueve tablas nuevas; de las existentes solo suma una clave única a `operadores`.

### Interpretaciones a validar con el asesor

- **El aviso de 30 días**: el pliego no fija anticipación.
- **El equipo compatible se le exige a toda unidad**, también a los vagones: el técnico 5.6.3 inc. 6 habla del material rodante sin distinguir.
- **Las licencias del personal van en una sola evidencia**, con el vencimiento más próximo, para no guardar datos de cada conductor.
- **El diámetro mínimo y la suficiencia del seguro no están en el pliego.** El primero lo fija el concesionario con su fundamento, y sin él ninguna unidad de ese tipo es apta. La segunda la juzga quien acepta la evidencia.

### Datos personales

- No se piden nombres, documentos ni números de licencia. El responsable, los dos motivos, la huella y la sal del archivo son columnas `reservado`: no salen en la auditoría, los eventos, el log ni los errores (con test), y la exportación completa sin los reservados las saca. No hay una lista exacta de columnas de acceso en otro paquete.
- El archivo lo bajan el operador dueño, el concesionario y la CNRT. Cada pedido se audita antes, también el rechazado; si no se pudo auditar, queda en el log solo con los ids.
- Las evidencias no salen en la exportación completa como archivos: salen las filas. No se revisó si el anexo de la exportación tiene que llevar estos archivos.

### Tests existentes que cambiaron

Ninguno exige menos. Cuatro listas exactas se extendieron con lo nuevo:

| Test | Exigía | Exige |
| --- | --- | --- |
| `src/http/plugin.test.ts` | las 31 rutas del módulo | las mismas y las 19 nuevas, con su permiso |
| `src/http/textosNoAdmitidos.test.ts` | un caso por cada ruta que recibe texto | los mismos y uno por cada ruta nueva |
| `src/db/textosDeLaAuditoria.test.ts` | las 19 columnas `reservado` | las mismas y las 5 nuevas |
| `src/contratos.test.ts` (sin tocar) | cada evento documentado | lo mismo, con los 10 eventos nuevos |

### Lo que falta en otros módulos (no se tocó)

- **`apps/api`: falta la tarea.** Pasarle al plugin de acceso `almacen` y `tamanoMaximoDeArchivo`. Hasta entonces presentar una evidencia responde 503 y no guarda nada. Al hacerlo, `apps/api/src/topeDeCuerposGrandes.test.ts` tiene la lista exacta `ALCANZADAS` de rutas con cuerpo grande: hay que sumar `POST /acceso/operadores/:id/evidencias` y `POST /acceso/material-rodante/:id/evidencias`.
- **`apps/worker`: falta la tarea.** Registrar `crearTareasDeAcceso({ concesion })` y `crearSuscriptoresDeAcceso({ concesion })`. Sin la tarea nadie recibe el aviso ni el evento de un vencimiento. El suscriptor tiene que estar antes de que STC publique (T2-66).

### Tarea propuesta (no creada)

**Acceso: verificación previa a la marcha, constancia e inmovilización preventiva.** Etapa 2, `modulos/acceso`, depende de T2-17, requisito REQ-ACC-022.

*Objetivo.* Registrar las verificaciones previas a la marcha de cada formación con su constancia, el plazo dado al operador y la inmovilización preventiva, y publicarlas para tráfico. Las comunicaciones fehacientes y el informe a la CNRT son T2-56.

*Criterio de aceptación.*

- Una formación se declara con su operador y sus unidades registradas; guarda y publica la tara total a esa fecha, que usa T2-31. Si a alguna unidad le falta algo (`evaluarFormacion`) o el operador no es apto, no se declara apta (test REQ-ACC-021).
- Cada verificación registra formación, operador, lugar por ramal y km, hora y resultado. Un incumplimiento genera la constancia, con su huella, y abre un reloj con el plazo que fija quien verifica: el pliego no da el número (test REQ-ACC-022).
- Una inmovilización, por riesgo inmediato, bloquea la formación y publica `acceso.formacion.inmovilizada` (formación, unidades, operador, ramal, km, hora e inmovilizada sí o no), que usan tráfico (T2-21) y el informe a la CNRT (T2-56). Levantarla exige registrar la corrección y publica el cambio (test).
- Verificar e inmovilizar exigen el rol `concesionario`, o `subcontratista` con ese ramal en su alcance (REQ-ACC-030). Un subcontratista solo levanta la que puso su empresa en un ramal de su alcance: la de otra empresa y la del concesionario le dan 403 (test). Un operador con la línea en su alcance recibe 403, también sobre lo suyo (test). `empresa_id` es la de quien verifica y `operador_empresa_id`, la del operador de la formación.
- Lo común de T2-17: tablas que rechazan el DELETE con su conservación, transacción que audita y publica, 404 de lo ajeno, y los textos que pueden nombrar a una persona, reservados.
- Pasa REQ-ACC-022 a `en-curso`: lo pasa a `hecho` T2-56.

*Fuentes.* Contrato 7.2.6.4; técnico 5.6.5; anexo IV 5.2; ADR 0009 y 0012.

*Dependencias a sumar:* a T2-21, T2-31 y T2-56, que hoy dependen de T2-17.

### Verificación

Node 24, dos procesos, contra PostgreSQL y MinIO reales, atendiendo como `crm_app`:

- `modulos/acceso` entero: 371 tests en verde. De `apps/api` y `apps/worker`, los que usan acceso y los de la exportación, en verde.
- Lint, límites, trazabilidad y los tipos de acceso, `apps/api` y `apps/worker`, en verde. La corrida completa de `pnpm verificar` queda para el CI.
- **Los tests no se vieron en rojo antes del código**: se escribieron juntos. En su lugar, se rompió cada una de doce reglas del código (quién fiscaliza, el alcance de los dos listados, el archivo ajeno, los textos en la auditoría, la evidencia vieja, el aviso repetido, la falla que corta, el reintento, el orden de STC, el mínimo sin configurar y el rango de la tara) y en las doce falló al menos un test.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** El sistema registra si cada operador cumple lo que se le exige para circular y si sus locomotoras y vagones están habilitados. El operador sube los documentos que lo prueban, que pueden ser licencias de conductores, y solo el concesionario los acepta. De ahí sale si el operador es «apto», que es lo que tráfico va a usar para autorizar sus trenes.
- **Por qué es sensible:** Los documentos tienen datos de personas (Ley 25.326) y quedan en un almacén que no permite borrarlos. Además, un «apto» equivocado dejaría circular a quien no cumple (contrato 7.2.6.1 a 7.2.6.3; 10.000 UP por formación, anexo IV 5.2).
- **Qué mirar:** ¿Está bien que las licencias de todo el personal entren en un solo documento, con el vencimiento más próximo? ¿Alcanza con que una sola persona del concesionario acepte lo que presentó un operador, o tienen que ser dos? ¿El equipo compatible se le exige también a los vagones? Mientras no se conecte la tarea de cada hora en el worker, un vencimiento no se avisa ni se publica.
- **Si está mal:** Una evidencia mal aceptada se revoca y el operador deja de ser apto en el acto. Los archivos subidos no se pueden borrar. Volver atrás el código no toca lo anterior: las tablas son nuevas, y las rutas todavía no reciben archivos hasta que `apps/api` les pase el almacén.
