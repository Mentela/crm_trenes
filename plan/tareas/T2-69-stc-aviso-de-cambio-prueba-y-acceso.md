---
id: T2-69
titulo: STC: aviso de cambio de sistema con 3 meses, datos del STC como prueba y acceso a los datos
etapa: 2
modulo: modulos/stc
estado: lista
depende: [T2-61, T2-63, T2-64, T2-65, T2-66, T2-68, T1-277, T1-287, T1-288, T1-290]
requisitos: [REQ-STC-021, REQ-STC-022, REQ-STC-023]
requiere_humano: true
---

## Objetivo

Controlar el aviso de 3 meses antes de un cambio de sistema, exportar los datos del STC como prueba y limitar quién ve cada dato.

## Criterio de aceptación

- Un cambio del sistema conectado de una línea (T1-81) o de versión mayor de la especificación (T2-61) exige fecha programada y la constancia de aviso a la CNRT y a cada operador con convenio vigente; activar el cambio antes de 3 meses calendario desde el último aviso se rechaza; los operadores sin aviso se listan; el cambio sin aviso no se activa (test REQ-STC-021).
- Dados un tren o un ramal con km y un período, sale una exportación con posiciones, AUV y sus cambios, mensajes, interrupciones, eventos del FAT y estado del enlace, ordenados por hora de origen, con la huella de la cadena de auditoría; generarla dos veces con el mismo corte da el mismo archivo; un suceso puede adjuntarla (test REQ-STC-022).
- Un usuario solo ve trenes, AUV y mensajes de su empresa, línea y ramal; un operador ve solo sus trenes; la CNRT ve todo en solo lectura; el texto libre de los mensajes solo lo ven las personas designadas del centro de control y quien investiga un suceso; cada consulta y exportación queda auditada con usuario, filtro y hora (test REQ-STC-023).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- **Designaciones:** esta tarea crea el registro de designaciones del centro de control de STC (quien lee el texto libre de los mensajes; quien investiga un suceso con acceso a un tren y período); no lee el registro de tráfico. Cada designación tiene usuario, función, línea y vigencia y se audita; crearla, revocarla o cambiar su vigencia exige, en el caso de uso, el rol `concesionario` en `usuario.roles`, y nadie crea, revoca ni cambia la vigencia de una designación propia (403). El caso de uso la exige además de `exigir`; no se agregan roles a `plataforma/identidad`. Tests de 403 para un operador, para un subcontratista, para la autodesignación, para la autorrevocación y para el cambio de vigencia propio (test REQ-STC-023).
- **La huella de la cadena sale por `anclarCabeza()`** (ADR 0020, punto 5, aceptado por delegación el 2026-12-14, [T1-295](T1-295-plan-aceptacion-del-adr-0020-y-seguimientos-de-las-pr-299-y-301.md)): la «huella de la cadena de auditoría» de la exportación de REQ-STC-022 es el `{ secuencia, huella }` de un ancla publicada por `anclarCabeza()` (la del período fijo, ADR 0020, punto 4, o la última publicada antes del corte), **nunca** la huella cruda de la cabeza ni la de otro registro, que revelaría la cola de depurados. La huella llega a `modulos/stc` por un **puerto inyectado** que la composición arma con `leerAnclajes()` de `@crm/auditoria` sobre el almacén de anclas (ADR 0021, punto 4; T1-288): el módulo no importa `@crm/archivos` ni lee la cadena. Si el puerto falla (almacén caído o manipulación), la exportación falla con un error propio y no sale sin la huella ni con otra. Test: la exportación trae una secuencia y una huella que están en el almacén de anclas, y no la de la cabeza si hay registros posteriores al ancla; con el puerto que falla, la exportación no se genera.
- Pasa REQ-STC-021 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-STC-022 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-STC-023 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/STC.md](../requisitos/STC.md)
- Contrato 7.7.3 y 7.7.4; técnico 9.3.2
- [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) (designaciones por módulo)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada en la revisión de la PR #53 (2026-11-27): crea el registro de designaciones del centro de control de STC con el contrato de designaciones (decisión 5 de T0-31): solo el concesionario designa, sin autodesignación, con línea, vigencia, auditoría y sus tests de 403.
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): nadie crea, revoca ni cambia la vigencia de una designación propia (tests de 403 para autodesignación, autorrevocación y cambio de vigencia propio); se enlaza el ADR 0012.
- **Dependencias del ancla (2026-12-14, revisión de la #305, [T1-296](T1-296-plan-seguimientos-de-las-pr-305-a-308-y-el-intermitente-de-la-conciliacion-de-fotos.md)):** depende de T1-277 (registro de ancla), T1-287 (almacén de anclas), T1-288 (`leerAnclajes()`) y T1-290 (el worker publica las anclas), todas humanas; T2-69 ya era humana.
