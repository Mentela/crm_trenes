---
id: T2-09
titulo: Tráfico: surcos, diagramas y horarios versionados contra las velocidades vigentes de la red
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-01, T2-05, T1-638]
requisitos: [REQ-TRA-005]
requiere_humano: false
---

## Objetivo

Planificar los surcos de cada operador con su recorrido por ramal y km y su horario, validados contra las velocidades vigentes de la red (T2-01), con versiones consultables a una fecha.

## Criterio de aceptación

- Cada surco tiene operador, tipo de tren (carga, pasajeros, servicio, zorra o maquinaria), origen, destino, recorrido por ramal y km, hora en cada punto y vigencia (test REQ-TRA-005).
- Un surco que no respeta las velocidades vigentes de los tramos (`velocidadesDeTramo`, permanentes y precauciones del contrato de T2-01) se rechaza con el tramo que lo impide (test REQ-TRA-005). Se recorre todo el trayecto con la velocidad vigente: donde falta el dato es «sin dato», nunca el valor de al lado (test).
- Un horario de pasajeros no entra en vigencia sin el acto de aprobación registrado; cada cambio crea una versión y la consulta a una fecha devuelve el diagrama que regía (test REQ-TRA-005).
- Publica `trafico.surco.versionado` documentado en `SPEC.md`.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** crear o versionar un surco, un diagrama o un horario y registrar su acto de aprobación exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador o un subcontratista con la línea en su alcance recibe 403 (test) y lee solo sus surcos, que guardan la empresa del operador en `operador_empresa_id` (nunca del cuerpo).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Primera tarea del módulo que usa `ConsultasDeRed`: la fábrica del plugin (y la de `src/worker.ts` si un suscriptor lo usa) lo recibe como propiedad opcional de sus dependencias, así `apps/*` sigue compilando; un caso de uso que lo necesita y no lo recibió falla con un error claro (test). Lo inyecta T2-48 en `apps/api` y T2-49 en `apps/worker`. Los tests del módulo usan una implementación en memoria de la interfaz.
- Pasa REQ-TRA-005 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 3.1, 9.1 y 9.2; contrato 7.1

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada el 2026-12-30 por [T2-99](T2-99-plan-ajustar-las-tareas-por-el-adr-0025.md): es la primera de tráfico que usa la velocidad de la vía, así que espera a [T1-638](T1-638-red-ferroviaria-prioridad-alta-la-ficha-y-el-tramo-dan-una-sola-via-en-el-km-donde-cambia.md). Los surcos usan `velocidadesDeTramo`, no la ficha ni `tramo`.
- Ajustada el 2026-12-30 por [T2-107](T2-107-plan-seguimientos-de-las-pr-642-a-649.md): suma qué hacer donde falta la velocidad (revisión de la PR #647).
