---
id: T2-10
titulo: Tráfico: capacidad por tramo en trenes por día con método versionado y recálculo ante cambios de la red
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-02, T2-09]
requisitos: [REQ-TRA-010]
requiere_humano: false
---

## Objetivo

Calcular la capacidad de cada tramo en trenes por día con un método documentado y versionado a partir de la red vigente, y publicarla para acceso. La capacidad comprometida por las asignaciones de acceso se suma en T2-18.

## Criterio de aceptación

- La capacidad de cada tramo se calcula con un método versionado (vía única o doble, puntos de cruce, SB de T2-02, velocidades y restricciones vigentes de T2-01) y guarda el método, sus parámetros y la fecha; el método se documenta en `SPEC.md` con la nota «Interpretación: validar con el asesor», porque el pliego no lo fija (test REQ-TRA-010).
- Recalcular con la misma versión y los mismos datos da el mismo resultado (test REQ-TRA-010).
- Un cambio de la red (`red-ferroviaria.secciones.cambiadas` o un cambio de velocidad) o de las restricciones recalcula solo los tramos afectados; el suscriptor es idempotente por `evento.id` (test REQ-TRA-010). Si la fábrica de `src/worker.ts` necesita el puerto, lo recibe como propiedad opcional y T2-49 lo inyecta.
- Publica `trafico.capacidad.calculada` (línea, ramal, tramo, día o período, trenes por día, versión del método, y el `recurso` y el número de versión del dato), documentado en `SPEC.md`, que usan acceso (T2-14, T2-15 y T2-93) y la foto de la TdP (T2-54). Cada recálculo que cambia el dato sube su versión: sin ese número, acceso no sabe si está publicado (test).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** versionar el método de cálculo de la capacidad o sus parámetros y pedir un recálculo exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador o un subcontratista con la línea en su alcance recibe 403 (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Deja REQ-TRA-010 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-18.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 3.1, 5.5.1 inc. 4 y 9.2
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada por la sesión de revisión al partir T2-07, 2026-12-30: la capacidad no se le muestra a un operador hasta que esté la regla de T2-20.
- Ajustada el 2026-12-30 por [T2-99](T2-99-plan-ajustar-las-tareas-por-el-adr-0025.md), por el [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md), ya aceptado: `trafico.capacidad.calculada` lleva el recurso y la versión del dato, que no es la del método.
