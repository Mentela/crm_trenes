---
id: T2-54
titulo: Tráfico: importación de la circulación de BCyL y foto de capacidad congelada en la TdP
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-87, T2-05, T2-09, T2-10, T2-11, T2-12, T2-13, T2-18, T2-19, T2-20, T2-21, T2-22, T2-23, T2-24, T2-25, T2-26, T2-27, T2-28, T2-29]
requisitos: [REQ-TRA-003]
requiere_humano: true
---

## Objetivo

Importar la historia de circulación de BCyL y congelar en la TdP la foto de capacidad y trenes por día de cada tramo. Es migración de datos reales: la aprueba una persona.

## Criterio de aceptación

- La importación deja cada circulación con su origen y la marca «BCyL, anterior a la TdP», rechaza o deja observadas las filas inconsistentes con el motivo y el texto original, y es idempotente; los tests usan datos de ejemplo, nunca datos reales en el repo (test REQ-TRA-003).
- El día de la TdP se congela una foto de la capacidad (T2-10, T2-18) y de los trenes por día de cada tramo con versión y huella, que ya no cambia; los indicadores (T2-27) se comparan contra esa línea de base (test REQ-TRA-003).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-TRA-003 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Contrato 5.2 y 5.3; técnico 9.1

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por la sesión de revisión al partir T2-05, 2026-12-30: suma T2-87, que fija el instante de la toma de posesión.
