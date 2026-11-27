---
id: T2-33
titulo: Acceso: incidentes con los operadores, uso de las ventanas asignadas y conflictos con reloj de 30 días hábiles
etapa: 2
modulo: modulos/acceso
estado: lista
depende: [T2-14, T2-19]
requisitos: [REQ-ACC-023, REQ-ACC-026, REQ-ACC-027]
requiere_humano: false
---

## Objetivo

Medir con la circulación real de tráfico el uso de cada ventana asignada, llevar el registro de incidentes con los operadores y tramitar sus reclamos y denuncias.

## Criterio de aceptación

- Se suscribe por nombre con esquema propio (lector tolerante, ADR 0009 §3) a `trafico.ventana.desvio` y `trafico.circulacion.transicion` (T2-05, T2-19) y a los sucesos con un tren del operador.
- Cada ventana asignada queda «usada», «usada con desvío» o «no usada» con una tolerancia configurable (nota «Interpretación: validar con el asesor»); un desvío o una ventana no usada genera un incidente; el uso efectivo por operador, tramo y período se calcula a una fecha y alimenta el factor de la asignación (test REQ-ACC-023).
- Cada incidente tiene tipo (desvío de ventana, constancia de verificación, inmovilización, suspensión de servicio, incumplimiento de convenio, conflicto, suceso con un tren del operador), operador, fecha y hora, ramal y km, descripción y estado hasta el cierre; se consulta por operador, línea y período (test REQ-ACC-026).
- Un reclamo registra el mecanismo del convenio que aplica; elevado a la CNRT abre un reloj de 30 DH con `@crm/plazos` (feriados nacionales), prorrogable con fundamento y nueva fecha; mientras está abierto, las solicitudes y el convenio del operador siguen su trámite (test REQ-ACC-027).
- Una denuncia ante la AC abre un expediente vinculado a las solicitudes y asignaciones que menciona y publica `acceso.denuncia.registrada` para regulatorio (test REQ-ACC-027).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** registrar, cambiar de estado o cerrar un incidente, fijar la tolerancia de uso de ventanas y prorrogar un reclamo exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`, o `subcontratista` con el ramal en su alcance (REQ-ACC-030); `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador con la línea en su alcance lee sus incidentes y recibe 403 si cierra uno suyo o cambia la tolerancia (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-ACC-023 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-026 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-027 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.8 y 7.2.9; técnico 5.6 y 5.7
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
