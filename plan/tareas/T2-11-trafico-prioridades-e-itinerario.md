---
id: T2-11
titulo: Tráfico: prioridades de circulación e itinerario de servicio versionado con evento para boletines
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-02, T2-09]
requisitos: [REQ-TRA-006, REQ-TRA-007]
requiere_humano: false
---

## Objetivo

Resolver los conflictos entre surcos con reglas de prioridad versionadas y generar el itinerario de servicio de cada línea desde la red vigente y los horarios regulares.

## Criterio de aceptación

- Las reglas de prioridad están en una tabla versionada con su fuente; ante dos surcos en conflicto se propone el orden según las reglas vigentes y se guarda la regla aplicada y quién confirmó (test REQ-TRA-006).
- El despacho de un tren de pasajeros antes de su hora de horario se rechaza (test REQ-TRA-006).
- El itinerario se genera desde la red vigente (SB y puntos de T2-02, estaciones y velocidades por el puerto) y los horarios regulares de T2-09, con número, versión, fecha de vigencia y huella; no se publica con una vigencia a menos de 24 h; dada una fecha devuelve el itinerario que regía y nunca hay dos vigentes a la vez para la misma línea (test REQ-TRA-007).
- Al publicarse emite `trafico.itinerario.publicado` (línea, número, versión, vigencia, huella), documentado en `SPEC.md`, que usa boletines (T2-75) (test REQ-TRA-007).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** versionar las reglas de prioridad, confirmar el orden ante un conflicto y generar o publicar el itinerario exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador o un subcontratista con la línea en su alcance recibe 403 (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-TRA-006 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-007 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 3.1 y 9.2; RO de San Martín y Urquiza arts. 2 y 14
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
