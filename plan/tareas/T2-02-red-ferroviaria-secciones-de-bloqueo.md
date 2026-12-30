---
id: T2-02
titulo: Red ferroviaria: secciones de bloqueo por sector sin superposición ni huecos y puntos del itinerario de servicio
etapa: 2
modulo: modulos/red-ferroviaria
estado: lista
depende: []
requisitos: [REQ-RED-030]
requiere_humano: false
---

## Objetivo

Registrar los sectores y las secciones de bloqueo (SB) de cada ramal con su vigencia, los sectores sin cobertura y sus puntos con teléfono, y publicarlos por el puerto y por evento para tráfico y STC.

## Criterio de aceptación

- Cada sección de bloqueo tiene sector, ramal, km desde y hasta y vigencia; dentro de un sector las secciones no se superponen ni dejan huecos (el alta o el cambio que los produce se rechaza) y una ubicación cae en exactamente una sección (test REQ-RED-030).
- Los sectores sin cobertura guardan sus km extremos y los puntos con teléfono (test REQ-RED-030).
- Cada cambio publica `red-ferroviaria.secciones.cambiadas` con línea, ramal, sector y vigencia, documentado en `SPEC.md` (test REQ-RED-030).
- Agrega al puerto `ConsultasDeRed` `seccionesDeBloqueo(conexion, { ramal, kmDesde?, kmHasta?, fecha })`, `seccionEn(conexion, { ramal, km, fecha })` y `sectoresSinCobertura(conexion, { ramal, fecha })`, probados contra la base.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** el alta o el cambio de un sector, una sección de bloqueo o un sector sin cobertura con sus puntos exige, en el caso de uso, el rol `concesionario` en `usuario.roles`, o `subcontratista` con el ramal en su alcance (REQ-ACC-030), porque la gestión de tráfico de un ramal subcontratado es del subcontratista (contrato 21.1.1; el alcance sale de los responsables de T1-06); `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador con la línea en su alcance recibe 403, y un subcontratista sobre un ramal que no administra también (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-RED-030 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- Técnico 9.1 y 9.2; RO de San Martín y Urquiza y ARO (STC) de los boletines de servicio 38, 137 y 230
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Las secciones de bloqueo no se congelan con el acta: ordenan la circulación y no son un bien recibido. Interpretación de la sesión de revisión, 2026-12-29: validar con el asesor.
- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): se agrega la separación de funciones (concesionario, o subcontratista en sus ramales) para que un operador no cambie las secciones de bloqueo.
