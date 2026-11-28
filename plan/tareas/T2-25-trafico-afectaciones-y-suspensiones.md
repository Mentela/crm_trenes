---
id: T2-25
titulo: Tráfico: afectaciones con programación especial y suspensiones por ramal con riesgo de abandono
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-20]
requisitos: [REQ-TRA-028, REQ-TRA-029]
requiere_humano: false
---

## Objetivo

Marcar las circulaciones afectadas por una interrupción, armar la programación especial hasta el restablecimiento y contar los días de suspensión de cada ramal para el riesgo de abandono.

## Criterio de aceptación

- Fija el contrato de las interrupciones que consume: `boletines.interrupcion.registrada` y `boletines.interrupcion.normalizada` (línea, ramal, km desde y hasta, causa, inicio, hora estimada y real de normalización) por nombre con esquema propio (lector tolerante, ADR 0009 §3), documentados en `SPEC.md`; boletines (T2-80) los publica con al menos esos campos. También toma las interrupciones de sucesos por nombre y admite el alta manual.
- Una interrupción sobre un tramo marca las circulaciones programadas que lo cruzan; la programación especial es una versión del programa con su motivo y vigencia; cada operador afectado queda notificado con constancia y su respuesta (test REQ-TRA-028).
- La hora de restablecimiento cierra la afectación; el tiempo hasta restablecer y los surcos perdidos por operador salen calculados (test REQ-TRA-028).
- Por ramal y año calendario se cuentan los días de suspensión seguidos y alternos desde las interrupciones y la situación de los tramos (puerto de red), sin contar los tramos sin operación ni a la demanda; avisa al llegar a umbrales configurables antes de 30 y de 60; el cómputo de un año pasado se reproduce igual; publica el contador con `trafico.suspension.contador` para regulatorio (test REQ-TRA-029; la regla del día lleva la nota «Interpretación: validar con el asesor»).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** registrar o cerrar una afectación, crear la programación especial y cargar una interrupción a mano exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador o un subcontratista con la línea en su alcance recibe 403 (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-TRA-028 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-029 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 9.2; contrato 7.3.9 y 28.3
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)
- [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) (contrato de eventos fijado por el consumidor)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): se enlaza en las fuentes el ADR 0012, que respalda el contrato de eventos fijado por el consumidor.
