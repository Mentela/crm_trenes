---
id: T2-56
titulo: Acceso: comunicaciones con constancia al operador y a la CNRT de decisiones, rechazos, constancias e inmovilizaciones
etapa: 2
modulo: modulos/acceso
estado: lista
depende: [T2-06, T2-07, T2-08, T2-14, T2-15, T2-16, T2-17, T2-33, T2-34, T2-37, T2-38]
requisitos: [REQ-ACC-011, REQ-ACC-021, REQ-ACC-022, REQ-ACC-025]
requiere_humano: true
---

## Objetivo

Generar y enviar con constancia los textos que fijan o limitan derechos de los operadores o salen hacia la CNRT: decisiones sobre solicitudes, rechazo de unidades, constancias de verificación, suspensiones de servicio e informe de inmovilización. Los aprueba una persona.

## Criterio de aceptación

- La decisión de rechazar, limitar o modificar una solicitud (T2-14) se notifica al operador con el fundamento, la hora y la constancia (huella del texto), con una plantilla versionada de `@crm/informes` (test REQ-ACC-011).
- El rechazo de una unidad de material rodante sale por comunicación fehaciente con constancia (test REQ-ACC-021).
- Un incumplimiento en la verificación se notifica al operador con su constancia y su plazo; una inmovilización emite el informe a la CNRT con hora y constancia, y la demora entre la inmovilización y el informe queda medida (test REQ-ACC-022).
- Una suspensión de servicio (T2-34) se notifica al operador con constancia (test REQ-ACC-025).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-ACC-011 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T2-14), con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-021 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T2-17), con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-022 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T2-17), con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-025 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T2-34), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.6, 7.2.7 y 7.2.10; técnico 5.6 y 5.7; anexo IV 5.2

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por la sesión de revisión al partir T2-07, 2026-12-30: de T2-07 no necesita más que los criterios. Lo que usa de los vinculados le llega por T2-14.
