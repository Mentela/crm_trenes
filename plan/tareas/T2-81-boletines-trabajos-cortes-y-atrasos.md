---
id: T2-81
titulo: Boletines: avisos de trabajos que afectan ventanas, cortes de vía por obra y atrasos al público
etapa: 2
modulo: modulos/boletines
estado: lista
depende: [T2-07, T2-92, T2-96, T2-18, T2-19, T2-20, T2-74, T2-76, T2-77, T2-78, T2-79, T2-80]
requisitos: [REQ-BOL-023, REQ-BOL-024, REQ-BOL-025, REQ-BOL-027, REQ-ACC-019]
requiere_humano: true
---

## Objetivo

Controlar los plazos de aviso de los trabajos que afectan ventanas y de los cortes de vía por obra, y avisar al público los atrasos de los trenes.

## Criterio de aceptación

- Un trabajo programado que se superpone con ventanas asignadas (`trafico.ventana-de-trabajo.aprobada`, T2-18, por nombre con esquema propio, lector tolerante, ADR 0009 §3) abre un reloj que vence al inicio del quinto DH anterior al comienzo, con `@crm/plazos` y feriados nacionales; se cumple con el aviso a la CNRT y a cada operador afectado con hora y constancia; un aviso después del vencimiento queda «cumplido tarde» salvo que el trabajo esté marcado «emergencia» con fundamento, que queda en la auditoría (test REQ-BOL-023).
- Un corte de vía por obra abre un reloj que vence 30 días corridos antes de su inicio para el aviso a los operadores con tráfico en el tramo y exige la notificación previa a la AC antes del inicio; cada aviso queda con hora y constancia; un corte que empieza sin la notificación o con avisos tardíos queda marcado y genera una alerta (test REQ-BOL-024).
- Cuando el atraso de un tren de pasajeros (`trafico.circulacion.atrasada`, T2-19) supera el umbral de su clase, genera el aviso con el atraso y la causa para cada estación siguiente de su recorrido y lo envía con hora y constancia; un atraso actualizado genera un aviso nuevo; el aviso se publica como evento para publicación web (test REQ-BOL-025).
- Se suscribe por nombre con esquema propio (lector tolerante, ADR 0009 §3) a los eventos de T2-92 y los proyecta: `acceso.vinculado.designado` y `acceso.vinculado.revocado` (usuario, `operadorEmpresaId`, línea, `vigenteDesde`, `vigenteHasta`), y `acceso.operador.vinculado` (`operadorEmpresaId`, línea, `vigenteDesde`, `vigenteHasta`, `esLaConcesionaria`, también en su baja). Trata como vinculado a todo usuario designado y a todo usuario cuya empresa sea una vinculada vigente en la línea, salvo la empresa concesionaria, para la que vale solo la designación.
- **Una restricción futura está publicada desde la última constancia** de los avisos a todos los operadores destinatarios (afectados o con tráfico en el tramo, REQ-BOL-023 y 024); mientras falte uno, sigue no publicada (test REQ-ACC-019: con dos operadores afectados y un solo aviso con constancia, un vinculado recibe 404 y queda registrado). Cada restricción futura lleva versión, y una publicación cubre solo las versiones que nombra.
- Al publicarse, publica `boletines.restriccion.publicada` (`restriccionId`, `publicacionId`, `linea`, `publicadaEn` = la última constancia, y `cubre`, la lista de `recurso` y `version`) con la forma que fijó T2-96 y documentado en `SPEC.md`, para el informe de accesos de acceso.
- **Leer una restricción futura no publicada** (avisos de trabajos y de cortes de vía por obra) da 404 y queda registrado con `auditarConsultaNoPublicada`; las lecturas permitidas de algo no publicado también se registran, y una publicada que recibe un vinculado queda registrada con su `publicacionId` (test REQ-ACC-019, con un usuario `operador` de la empresa vinculada, sin designación). Una restricción que ya rige no pasa por esa función ni da 503 por la auditoría ocupada (test).
- Las tablas de avisos de trabajos, de cortes y de atrasos con sus constancias rechazan el DELETE (trigger); un test recorre todas las tablas de registros del módulo que pide REQ-BOL-027 (boletines de novedades, BV, BS, anulaciones, colaciones, copias, constancias de entrega y avisos, incluidos los de T2-80) e intenta borrar en cada una; la exportación completa en formato abierto (`@crm/db`, T1-56) incluye todos esos registros con sus huellas verificables (test REQ-BOL-027).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-BOL-023 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BOL-024 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BOL-025 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BOL-027 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-019 a `Estado: hecho`, con al menos un test que lo nombra en el título, **solo si el texto del requisito ya precisa la excepción** del intento que no se pudo auditar (`plan/decisiones.md`, 2026-12-30). Mientras no la precise, lo deja en `en-curso`: ese cambio es de Lorenzo.

## Fuentes

- [plan/requisitos/BOL.md](../requisitos/BOL.md)
- Contrato 7.3.6, 7.3.9 y 7.9.6; técnico 5.4.4.3 y 24.3.2; RO de San Martín y Urquiza art. 142
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)
- [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada en la revisión de la PR #53 (2026-11-27): rechaza con `auditarConsulta` las lecturas de restricciones futuras no publicadas por un vinculado y cierra REQ-ACC-019 (agrega T2-07 y T2-20); cierra REQ-BOL-027 con el DELETE rechazado en todas las tablas y la exportación completa (agrega T2-74 y T2-77, que con T2-80 la hacen descendiente de todas las que lo listan).
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): proyecta también `acceso.operador.vinculado` y `acceso.publicacion.realizada` de T2-07 (vinculado es también todo usuario de una empresa vinculada vigente; no publicado es lo que no cubre una publicación) y agrega T2-76, T2-78 y T2-79 a depende, porque crean registros que recorre el test de cierre de REQ-BOL-027.
- Ajustada en la revisión final del último commit de la PR #53 (2026-11-28, sesión de revisión): la restricción está publicada recién con la constancia del último operador destinatario (no la del primero) y se publica `boletines.restriccion.publicada` para el informe de accesos de T2-07.
- Ajustada por la sesión de revisión al partir T2-07, 2026-12-30: suma T2-92 y T2-96, que tienen lo que antes daba T2-07. Los campos van en camelCase, y `acceso.operador.vinculado` trae `esLaConcesionaria`. La forma de `boletines.restriccion.publicada` la fija T2-96.
- Ajustada el 2026-12-30 por [T2-99](T2-99-plan-ajustar-las-tareas-por-el-adr-0025.md), por el [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md), ya aceptado: manda sobre las notas anteriores. Leer lo no publicado da 404 y no 403, se registra con `auditarConsultaNoPublicada`, y `boletines.restriccion.publicada` suma `publicacionId` y `cubre`. No suma T2-95 a `depende` porque ya la trae T2-96.
