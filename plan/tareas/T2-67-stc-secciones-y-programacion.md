---
id: T2-67
titulo: STC: catálogo de secciones de bloqueo y programación de trenes hacia el STC
etapa: 2
modulo: modulos/stc
estado: lista
depende: [T2-02, T2-20, T2-62, T2-66]
requisitos: [REQ-STC-015, REQ-STC-016, REQ-STC-019]
requiere_humano: true
---

## Objetivo

Mantener el catálogo de secciones de bloqueo que se envía al STC, derivado de las secciones de la red (T2-02), y enviar la programación de trenes de tráfico.

## Criterio de aceptación

- Cada SB tiene ramal, km desde y hasta, vía y nombre, a partir de las secciones del puerto de red; el nombre se valida contra la nomenclatura (siglas de las dos estaciones en vía única, sigla más P, D o X dentro de una estación, número de vía en vía doble) salvo variante con el boletín de servicio que la dispone; dos SB de la misma vía no se superponen y los km de un sector con STC sin SB se listan (test REQ-STC-015).
- Cada cambio exige boletín de servicio y fecha y conserva la versión anterior; la exportación al itinerario y la conciliación con el catálogo del STC listan cada diferencia (test REQ-STC-015).
- **Se aplica el [ADR 0026](../../docs/adr/0026-frontera-con-la-seguridad-vital.md).** El catálogo lo aprueba una persona distinta de quien lo cargó, con la diferencia completa a la vista y la fecha desde la que rige (tests, uno con la misma persona). Mandar la programación no pide ni cancela una AUV.
- Un tren programado (`trafico.tren.programado`, T2-20, por nombre con esquema propio, lector tolerante, ADR 0009 §3) se envía con prefijo, tipo, operador, locomotoras, SB de origen y de destino y horario, y sus cambios y cancelaciones también; la confirmación del STC queda registrada (test REQ-STC-016).
- Una solicitud de entrada de un prefijo sin programación crea un tren «no programado» y publica un evento para tráfico; una solicitud de un tren de un operador sin convenio vigente (convenios de acceso, por nombre) se marca (test REQ-STC-016).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- La programación de un tren cuya locomotora de cabeza no tiene terminal compatible habilitada a la fecha del tren (registro de T2-66) no se envía al STC: se rechaza con el motivo, queda registrada y publica un evento para tráfico y acceso; habilitada la terminal, un nuevo envío la acepta (test REQ-STC-019).
- Pasa REQ-STC-015 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-STC-016 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-STC-019 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/STC.md](../requisitos/STC.md)
- ARO (STC) de los boletines de servicio 38, 137 y 230; técnico 9.3.1 inc. 3
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada en la revisión de la PR #53 (2026-11-27): agrega el rechazo de la programación sin terminal compatible habilitada, que T2-66 delegaba aquí sin que estuviera, y cierra REQ-STC-019 (ya depende de T2-66).
- Ajustada el 2026-12-31 por [T2-123](T2-123-plan-la-frontera-con-la-seguridad-vital-y-seguimientos.md): suma un criterio del [ADR 0026](../../docs/adr/0026-frontera-con-la-seguridad-vital.md): una sección mal cargada es un riesgo vital (hallazgos 16 §4).
