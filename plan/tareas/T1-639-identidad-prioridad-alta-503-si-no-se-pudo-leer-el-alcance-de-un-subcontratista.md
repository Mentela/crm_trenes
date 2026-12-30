---
id: T1-639
titulo: Identidad: prioridad alta: 503 si no se pudo leer el alcance de un subcontratista
etapa: 1
modulo: plataforma/identidad
estado: bloqueada
depende: []
requisitos: [REQ-RED-006]
requiere_humano: true
---

## Objetivo

Los ramales de un subcontratista se leen de la red en cada pedido. Si esa lectura falla o se vence, hoy queda sin alcance y recibe 404 o listas vacías, que le dicen que no existe algo que existe. La sesión de revisión propone que reciba 503.

## Pregunta para Lorenzo

El ADR 0009 (§4) decide: «Si la consulta falla, el alcance queda vacío (se niega; nunca se abre)». Con eso, un subcontratista recibe hoy 404 o una lista vacía cuando la base no contesta.

**¿Se cambia esa parte del ADR 0009 para que reciba 503, «probá de nuevo»?** En los dos casos no ve ningún dato.

- **Si sí** (lo que propone la sesión de revisión): deja de creer que no existe algo que existe. A cambio, mientras dure la falla no puede usar ninguna ruta con permiso, tampoco las que no miran sus ramales. Se deja escrito en un ADR y esta tarea y [T1-643](T1-643-api-prioridad-alta-el-503-del-alcance-del-subcontratista.md) pasan a `lista`.
- **Si no:** queda como hoy, y las dos se cierran sin cambios.

## Criterio de aceptación

Vale solo si Lorenzo contesta que sí.

- **Una sola regla:** si la lectura falla, se vence o contesta algo mal formado, quien tiene el rol `subcontratista` recibe 503 con código propio y `Retry-After` en toda ruta con permiso, antes de llegar a la ruta. También en las que no miran el alcance, como el procedimiento vigente, porque el plugin no las distingue (test). No muestra ningún dato ni dice si algo existe: la respuesta es igual para un id que existe y uno que no (tests por ruta: un listado, un id que existe, uno que no y una escritura, que no escribe).
- Nunca se abre el alcance. Una lectura correcta sin ramales asignados sigue como hoy: listas vacías y 404 (test).
- Vale solo para quien tiene el rol `subcontratista`. Los demás no pasan por esa lectura y no cambian (test).
- Las rutas públicas contestan como hoy. El 401 y el 403 por rol salen antes de la lectura, también como hoy (tests).
- El error queda en el log con el `traceId` y la empresa, sin nombre ni correo (test).
- El 503 se prende con una opción del plugin, apagada por omisión. Sin ella todo sigue como hoy, así que esta tarea entra sola y no rompe ningún test. La prende la API en T1-643.
- Tests vistos en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-006 y REQ-PLA-006; contrato 21.1 y 21.2; ADR 0009 §4
- `plataforma/identidad/src/plugin.ts:97-123` (`conAlcanceDeRed`) y `:190`

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final»: decide qué ve cada empresa.
- **Bloqueada:** la propone la sesión de revisión, 2026-12-30, y falta la decisión de Lorenzo, porque cambia lo que decide un ADR ([decisiones](../decisiones.md), «Pendientes de revisar»). Si se aprueba, va antes de producción. T2-20 depende de esta.
- **Orden:** primero esta y después T1-643. Al revés, el OpenAPI anunciaría una respuesta que no existe. Sin la opción, esta rompería `apps/api/src/asignacionesDeRed.test.ts:149`, que es de otro módulo.
- **Tests que hoy exigen el alcance vacío:** tres en `plataforma/identidad/src/plugin.test.ts:376`, `:388` y `:397` (la red falla, no responde a tiempo, respuesta mal formada). Quedan como están, para la opción apagada, y se suman los mismos tres casos con la opción prendida.
