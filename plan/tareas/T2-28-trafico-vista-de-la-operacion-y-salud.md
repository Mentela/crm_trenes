---
id: T2-28
titulo: Tráfico: vista consolidada de la operación, cronología para la AC y salud del módulo por línea
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-19, T2-22, T2-24, T2-25, T2-89, T2-91]
requisitos: [REQ-TRA-032, REQ-TRA-024, REQ-TRA-001]
requiere_humano: false
---

## Objetivo

Dar la vista consolidada de la operación a un instante, la cronología completa por tren, tramo u operador para la AC y la salud del sistema de tráfico por línea.

## Criterio de aceptación

- La vista devuelve, a un instante, los trenes en circulación con posición, estado, AUV vigente y atraso, los bloqueos y afectaciones vigentes y la ocupación de los patios; cada operativo de carga se sigue desde el programa de carga en el desvío particular hasta la descarga; el contenido respeta el alcance de quien consulta (empresa, línea, ramal y operador) y la CNRT lo ve en solo lectura (test REQ-TRA-032). Se consulta con refresco periódico: un canal nuevo de tiempo real necesitaría un ADR.
- Cada AUV, asignación recibida, incidencia, orden del CCT, mensaje y cambio de plan queda en la cadena inalterable de la plataforma con su retención; la consulta por tren, tramo, operador o rango de fechas devuelve la cronología completa; la AC la consulta en solo lectura y cada consulta queda auditada (`auditarConsulta`); la exportación de un período es reproducible y verificable (test REQ-TRA-024).
- La salud del módulo por línea informa «operativo» solo si responden la planificación, el registro de autorizaciones y la supervisión, y si el enlace del STC está operativo (proyección de `stc.enlace.*` de T2-24) o la línea está en modo de contingencia declarado (test REQ-TRA-001).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-TRA-032 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-024 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-001 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T2-05, T2-87, T2-89, T2-90 y T2-91), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 9.1.3, 9.2 y 9.2.5; contrato 24.3.3

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada el 2026-12-30 por [T1-629](T1-629-plan-registros-al-dia-despues-de-la-587.md) (revisión de la PR #626): suma [T2-89](T2-89-api-conectar-la-toma-de-posesion-de-trafico.md) y [T2-91](T2-91-worker-avisar-si-la-toma-de-posesion-no-coincide-con-el-acta.md) a depende. La vista de la operación necesita la toma de posesión conectada en la API y el aviso de que su fecha no coincide con la del acta.
