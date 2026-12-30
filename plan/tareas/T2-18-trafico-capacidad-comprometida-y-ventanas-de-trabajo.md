---
id: T2-18
titulo: Tráfico: asignaciones recibidas de acceso, capacidad comprometida, saturación y ventanas de trabajo compatibles
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-10, T2-13, T2-14]
requisitos: [REQ-TRA-010, REQ-TRA-011, REQ-TRA-012]
requiere_humano: false
---

## Objetivo

Recibir las ventanas asignadas por acceso, calcular la capacidad comprometida y la saturación de cada tramo, y comparar las ventanas de trabajo de mantenimiento y obras con los surcos asignados.

## Criterio de aceptación

- Se suscribe por nombre a `acceso.ventana.asignada` (T2-14) con esquema propio (lector tolerante, ADR 0009 §3); la capacidad comprometida de un tramo en un día es la suma de los surcos asignados (test REQ-TRA-010).
- La saturación es la comprometida sobre la capacidad; los umbrales son configurables y versionados; el listado de tramos sobre el umbral sale por línea y por día con su serie histórica; un tramo saturado permite registrar el pedido de escalonamiento a cada operador con su respuesta y fecha (test REQ-TRA-011).
- Una ventana de trabajo pedida por un usuario con designación vigente de agente de Vía y Obras en la línea (registro de designaciones de T2-13; no se crea otro), o por evento de mantenimiento u obras (por nombre con esquema propio, documentado en `SPEC.md` para cuando existan esos módulos), se compara con los surcos asignados y devuelve los que afecta; no se aprueba sin una reprogramación registrada para cada uno, con el operador notificado y su respuesta (test REQ-TRA-012).
- **La capacidad comprometida y cada ventana de trabajo llevan recurso y número de versión.** Cada versión nueva de la capacidad comprometida publica `trafico.capacidad-comprometida.calculada`, y cada ventana aprobada, `trafico.ventana-de-trabajo.aprobada`. Los dos llevan `recurso`, `version`, `linea` y período (desde y hasta), y quedan documentados en `SPEC.md` (test de cada uno). Sin esos campos acceso no los conoce y no se pueden publicar (T2-93).
- Una ventana de obra a menos de 30 días de su inicio queda marcada «sin aviso de 30 días»; cada ventana aprobada publica `trafico.ventana-de-trabajo.aprobada` (recurso, versión, línea, período, tramo, horario, tipo, surcos y operadores afectados, emergencia sí o no), documentado en `SPEC.md`, que usan boletines (T2-80, T2-81) y acceso (T2-93) (test REQ-TRA-012).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** versionar los umbrales de saturación, pedir un escalonamiento, aprobar una ventana de trabajo y registrar sus reprogramaciones exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`, además de la designación de Vía y Obras de T2-13 para pedir la ventana; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador o un subcontratista con la línea en su alcance recibe 403 al aprobar una ventana o pedir un escalonamiento (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-TRA-010 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T2-10), con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-011 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-012 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 3.1, 9.2 y 11.2; contrato 7.3
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)
- [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) (designaciones por módulo)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): depende de T2-13 y usa su registro de designaciones para el agente de Vía y Obras, en lugar de crear otro.
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): se enlaza en las fuentes el ADR 0012, que respalda las designaciones por módulo.
- Ajustada por la sesión de revisión al partir T2-07, 2026-12-30: la capacidad y las ventanas de trabajo no se le muestran a un operador hasta que esté la regla de T2-20.
- Ajustada el 2026-12-30 por [T2-99](T2-99-plan-ajustar-las-tareas-por-el-adr-0025.md), por el [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md), ya aceptado: la capacidad comprometida y las ventanas de trabajo llevan versión, línea y período, antes de que T2-20 las sirva, y la capacidad comprometida tiene su evento.
