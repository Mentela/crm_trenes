---
id: T2-19
titulo: Tráfico: atrasos y desvíos respecto del programa y tren sin contacto con alerta y emergencia
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-12, T2-13, T2-18]
requisitos: [REQ-TRA-015, REQ-TRA-027]
requiere_humano: false
---

## Objetivo

Calcular el atraso de cada circulación en cada punto, avisar al superar los umbrales de pasajeros, detectar la salida de la ventana asignada y escalar el tren sin contacto.

## Criterio de aceptación

- El atraso en cada punto es la diferencia entre la hora real (T2-12) y la programada; al superar 10 minutos un tren urbano o 30 un tren general se publica `trafico.circulacion.atrasada` con el tren, el atraso y la causa cargada, una sola vez por umbral (test REQ-TRA-015). La causa de un atraso la fija o confirma el concesionario; el operador puede proponerla, pero no fijarla (test REQ-TRA-015). Urbano es lo que marca el itinerario (nota «Interpretación: validar con el asesor»).
- Una circulación que sale de su ventana asignada publica `trafico.ventana.desvio` (operador, ventana, desvío) para acceso; el cumplimiento de rutas y frecuencias programadas sale por línea, operador y mes (test REQ-TRA-015).
- Con informes de posición simulados y reloj inyectado, una circulación con AUV vigente pasa a «alerta» a los 20 minutos sin contacto y a «emergencia» a los 30 minutos de la hora prevista de llegada a la SB de destino; en un sector sin cobertura (T2-02), a las 3 h de la hora en que debía comunicarse; un contacto nuevo la vuelve a normal con la hora (test REQ-TRA-027).
- Cada cambio de estado publica `trafico.circulacion.sin-contacto` (la emergencia la toma sucesos por nombre) y muestra los trenes próximos y el cruce previsto (test REQ-TRA-027). La cuenta corre en una tarea programada de `src/worker.ts`.
- Documenta en `SPEC.md` los eventos publicados, que usan acceso (T2-33) y boletines (T2-81).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** fijar o confirmar la causa de un atraso exige, en el caso de uso, el rol `concesionario` en `usuario.roles`; es una acción única de la concesión, así que un subcontratista también recibe 403; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador con la línea en su alcance recibe 403 (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-TRA-015 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-027 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 3.1 y 9.2; RO de San Martín y Urquiza art. 116; anexo 1 del técnico, SO-PE-001
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): la causa de un atraso la fija o confirma el concesionario (403 al operador), porque la causa reparte la responsabilidad del atraso.
