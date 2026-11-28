---
id: T2-57
titulo: Acceso: legajo de prueba del trato no discriminatorio e informe mensual de gestión de acceso a 5 días hábiles
etapa: 2
modulo: modulos/acceso
estado: lista
depende: [T2-27, T2-40, T2-56]
requisitos: [REQ-ACC-016, REQ-ACC-028, REQ-ACC-030]
requiere_humano: true
---

## Objetivo

Emitir para la CNRT el legajo de prueba del trato no discriminatorio y el informe mensual de gestión de acceso, con los de cada subcontratista. Son presentaciones ante la autoridad: las aprueba una persona.

## Criterio de aceptación

- Dado un operador y un período, emite con `@crm/informes` el legajo con sus solicitudes, las similares de vinculados y terceros, las asignaciones, los fundamentos, las versiones de criterios y de algoritmo y los requisitos aplicados, con su huella; emitirlo de nuevo con el mismo corte da la misma huella (test REQ-ACC-016).
- El informe de un mes y una línea reúne los seis rubros (el peaje sale de peaje, `peaje.liquidacion.aprobada` de T2-40, y la carga y el uso de capacidad de tráfico, `trafico.mes.cerrado` de T2-27); vence al final del quinto día hábil del mes siguiente; no se emite si a un rubro le faltan datos, salvo «sin movimientos»; la emisión queda con huella y regenerarlo con el mismo corte da el mismo documento (test REQ-ACC-028).
- Un subcontratista emite su informe mensual con los seis rubros y la constancia de copia al concesionario; el informe consolidado de la línea incluye los de cada subcontratista (test REQ-ACC-030).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-ACC-016 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-028 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-030 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T2-06), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.6, 21.4 y 24.1.2; anexo IV 5.5

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
