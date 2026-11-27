---
id: T2-20
titulo: Tráfico: programa diario, detalle de trenes a circular por estación, trenes no programados y zorras
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-09, T2-15, T2-18]
requisitos: [REQ-TRA-008, REQ-TRA-009]
requiere_humano: false
---

## Objetivo

Generar el programa del día desde los surcos vigentes, los planes de carga de acceso y los trenes adicionales, emitir el detalle de trenes a circular por estación y tratar los trenes no programados y las zorras.

## Criterio de aceptación

- Se suscribe por nombre a `acceso.plan-de-carga.aprobado` (T2-15) con esquema propio (lector tolerante, ADR 0009 §3). El programa del día se genera desde los surcos vigentes, los planes de carga y los trenes adicionales aprobados (test REQ-TRA-008).
- El detalle de trenes a circular de cada estación tiene todos los campos del formulario y se emite a la hora fijada para esa estación; un cambio posterior crea una versión nueva y notifica solo a las estaciones afectadas; el programa de operativo, el aviso de llegada y la orden de salida se emiten desde el programa con número y hora (test REQ-TRA-008).
- Publica `trafico.programa.emitido` (línea, día, versión, trenes con operador, recorrido y horario) y `trafico.tren.programado` / `trafico.tren.cancelado`, documentados en `SPEC.md`, que usan boletines (T2-77) y STC (T2-67).
- Un pedido de entrada de un tren no programado crea una circulación «no programada» con el tipo que declara; si su recorrido y su hora se cruzan con el detalle declarado de una zorra, publica `trafico.zorra.requiere-boletin` y no deja pasar la circulación a «lista para partir» hasta recibir `boletines.boletin-de-via.emitido` que la cubra (por nombre con esquema propio, lector tolerante, ADR 0009 §3: campos mínimos `boletin`, `linea`, `ramal`, `kmDesde`, `kmHasta`, `rigeDesde`, `motivo` y `origenId`, documentados en `SPEC.md`; boletines, T2-72 y T2-79, lo publica con al menos esos campos) (test REQ-TRA-009).
- Un encarrilamiento de zorra declarado a menos de 10 minutos de la hora de pasada de un tren por ese punto se rechaza con el tren que lo impide (test REQ-TRA-009).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** generar o versionar el programa del día, aprobar un tren adicional, emitir el detalle por estación, el programa de operativo, el aviso de llegada y la orden de salida, y admitir un tren no programado exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador o un subcontratista con la línea en su alcance recibe 403 (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-TRA-008 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-009 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 3.1 y 9.2; RO de San Martín y Urquiza arts. 40 a 43
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
