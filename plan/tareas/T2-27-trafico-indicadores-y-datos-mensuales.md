---
id: T2-27
titulo: Tráfico: indicadores verificables, trenes por día para graduar multas y datos mensuales de circulación
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-18, T2-19, T2-20, T2-21, T2-25]
requisitos: [REQ-TRA-033, REQ-TRA-034, REQ-TRA-035]
requiere_humano: false
---

## Objetivo

Calcular los indicadores de desempeño con fórmulas versionadas, los trenes por día de una ubicación para graduar multas y los datos mensuales de circulación que usan acceso, peaje y regulatorio.

## Criterio de aceptación

- Cada indicador (puntualidad, trenes por día por tramo, km-tren, toneladas brutas por km, utilización de la capacidad, tiempos de AUV, afectaciones y restablecimiento, estos dos desde las afectaciones con su hora de restablecimiento de T2-25) tiene una fórmula versionada; se calcula con una fecha de corte y regenerarlo con la misma versión y corte da el mismo resultado; desde cada valor se llega a las circulaciones que lo componen (test REQ-TRA-033).
- Dada una ubicación o un tramo y una fecha, devuelve los trenes por día de los 30 días anteriores, el promedio y la franja del anexo IV (menos de 10, de 10 a 30, más de 30), con las circulaciones que lo componen; la serie mensual de trenes y toneladas por tramo se conserva (test REQ-TRA-034).
- Por mes, empresa, operador y tramo se obtienen trenes, km, toneladas brutas y netas, toneladas-km brutas, km de trenes de pasajeros y su frecuencia y el uso de la capacidad; la conciliación contra los planes de carga (proyección de `acceso.plan-de-carga.aprobado` de T2-20) lista por operador y tramo las diferencias con su signo; un mes cerrado no cambia y una corrección posterior queda como ajuste con fecha (test REQ-TRA-035).
- Al cerrar el mes publica `trafico.mes.cerrado` (y `trafico.mes.ajustado`) con esos datos por operador, tramo y tren, documentado en `SPEC.md`, que usan peaje (T2-36, T2-39, T2-40) y acceso.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** versionar la fórmula de un indicador y cerrar o ajustar un mes exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador o un subcontratista con la línea en su alcance recibe 403 (test) y ve solo sus datos.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-TRA-033 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-034 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-035 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 9.2; anexo IV 5.3.1.2 y 5.5; contrato 24.1.2

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): depende también de T2-20 y T2-25, porque usa la proyección de planes de carga de T2-20 y las afectaciones de T2-25.
