---
id: T2-37
titulo: Acceso: neutralidad con fundamento para vinculados, prioridad de pasajeros, indicador trimestral y comparación de peaje
etapa: 2
modulo: modulos/acceso
estado: lista
depende: [T2-14, T2-16, T2-30]
requisitos: [REQ-ACC-012, REQ-ACC-013, REQ-ACC-014, REQ-ACC-006, REQ-ACC-031]
requiere_humano: false
---

## Objetivo

Probar el trato no discriminatorio: fundamento obligatorio cuando gana un vinculado sin mejor puntaje o un tren de carga sobre uno de pasajeros con convenio, indicador trimestral de neutralidad y comparación del peaje de cada tercero con el de los vinculados.

## Criterio de aceptación

- Cuando una solicitud de un vinculado y una de un tercero compiten por la misma capacidad y gana la del vinculado sin mejor puntaje, la asignación exige un fundamento propio que queda en la auditoría y sale marcada en el indicador y en el legajo (test REQ-ACC-012).
- Por línea, tramo y período se ve la capacidad asignada o reservada para la operación propia y la de cada vinculado, la usada y la diferencia. Un límite fijado por la Secretaría de Transporte se registra con su acto y su vigencia, y una asignación que lo supere se rechaza (test REQ-ACC-012; Res. MEC 1984/2026, anexo, art. 7).
- Una asignación que desplace un servicio de pasajeros con convenio vigente, o que dé a un tren de carga capacidad sobre uno de pasajeros en un tramo del convenio, exige fundamento (tests REQ-ACC-006 y REQ-ACC-031).
- Al cerrar cada trimestre, por línea, el indicador calcula la tasa de asignación de vinculados y de terceros sobre las solicitudes similares en ventanas de alta demanda; con más de 15 puntos de diferencia marca «presunción de incumplimiento» con las solicitudes que lo explican; recalcular un trimestre cerrado da el mismo resultado; alta demanda, similitud y desviación son parámetros versionados con la nota «Interpretación: validar con el asesor» (test REQ-ACC-013).
- Con `peaje.precio.versionado` (T2-30, por nombre con esquema propio, lector tolerante, ADR 0009 §3) compara cada tercero con los vinculados en servicios comparables (US$ por tonelada-km bruta, misma clase de vía, tipo de carga y rango de extensión); más del 10 % sin uno de los seis factores objetivos de la norma registrado genera una alerta con los datos de ambos; registrar el factor exige su fundamento y queda en la auditoría (test REQ-ACC-014).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** registrar el fundamento de una asignación a un vinculado o del desplazamiento de un servicio de pasajeros, el factor objetivo de una diferencia de peaje y los parámetros versionados del indicador exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-80). Un operador o un subcontratista con la línea en su alcance recibe 403, y un usuario designado como vinculado (T2-07) también, aunque tenga el rol `concesionario` (tests).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-ACC-012 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-013 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-014 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-006 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T2-16), con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-031 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T2-16), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.3.4, 7.2.4 y 7.2.6; circular 5, consulta 83 ([Res. MEC 1984/2026](../../docs/normas/res-mec-1984-2026.md), anexo, art. 7); anexo IV 5.2
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
