---
id: T1-527
titulo: Identidad: lo que sigue al camino de la dirección no queda en la auditoría
etapa: 1
modulo: plataforma/identidad
estado: hecha
depende: [T1-404, T1-523]
requisitos: [REQ-PLA-001, REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Al rechazar un acceso, y al auditar la lectura de una ruta reservada, identidad guarda la dirección sin la consulta, porque un filtro puede llevar el nombre de una persona. La corta solo en `?` (`sinQuery`, dos usos en `plataforma/identidad/src/plugin.ts`). Si la dirección separa la consulta con `#`, o viene en forma absoluta, lo que sigue queda en la auditoría, que no se puede corregir, y en el `instance` del error. **Tiene que estar antes de cargar datos reales, de cualquier módulo.**

## Criterio de aceptación

- Los dos usos guardan solo el camino: sin `?`, sin `#`, y sin el esquema ni el servidor si la dirección es absoluta. Una dirección que no se puede leer no rompe el rechazo ni la auditoría.
- Tests por la red, vistos en rojo antes, para el `instance` de un 401 y de un 403 y para la auditoría de una ruta reservada, con `?`, con `#` y en forma absoluta.
- La dirección que ya se guardaba bien no cambia. Los asserts existentes no se aflojan. `pnpm verificar` en verde.
- La API tiene la misma función (`apps/api/src/direccion.ts`). La nota dice si conviene una sola en `plataforma/nucleo`; no se cambia otro módulo en esta tarea.

## Fuentes

- Ley 25.326, arts. 4 y 9; técnico 9.2.6; contrato 24.3.3; REQ-PLA-001 y REQ-PLA-003.

## Notas

- Prioridad media. Lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Pedida por la sesión de revisión en la PR #538, 2026-12-25.

### Qué se hizo (2026-12-28)

- Los dos usos de `sinQuery` pasan a `soloElCamino` (`plataforma/identidad/src/direccion.ts`): saca el esquema y el servidor (con usuario, clave y puerto) y corta en el primer `?` o `#`, como el enrutador de Fastify. No lanza. Vale también para la auditoría de las consultas de la CNRT, que sale del mismo lugar.
- El camino queda como vino, sin decodificar. Una dirección que empieza con `/` y no trae `#` se guarda igual que antes.
- Una línea en `SPEC.md`. `docs/arquitectura.md` no cambia: no hay patrón nuevo.

### Qué pasa con cada forma, por la red

- **`/ruta?…` y `/ruta#…`:** llegan a la ruta. Con `#`, antes quedaba todo en la auditoría y en el `instance`.
- **`http://servidor/ruta?…`:** llega a la ruta. Antes se guardaban el servidor y, si venían, el usuario y la clave.
- **`http://servidor/ruta#…`:** Fastify responde 400 antes de elegir la ruta: no hay rechazo ni auditoría de identidad. Lo mismo con un servidor ilegible o un `%zz`. Un test lo fija; la función igual las corta, con sus tests sin red (`src/direccion.test.ts`).

### ¿Una sola función en `plataforma/nucleo`?

Sí, conviene: `apps/api/src/direccion.ts` corta en `?` y `#`, pero deja el servidor de una dirección absoluta en el `instance` y en el log de la API. Con una sola en el núcleo se arregla eso y no se separan otra vez. Son tres paquetes (`nucleo`, `identidad` y `api`): va en otra tarea, que falta abrir. El log y el `instance` se pueden borrar; la auditoría, no, y esa queda cerrada acá.

### Límites

- **Lo que va dentro del camino se guarda,** también un `?` o un `#` codificados (`%3F`, `%23`): son parte del parámetro de la ruta. No se revisó si alguna ruta lleva datos de una persona en el camino.
- Lo auditado antes de este cambio no se corrige.
- El 400 de Fastify por una dirección ilegible repite la dirección en la respuesta. Ya era así (nota de T1-523) y no pasa por identidad.
- `apps/datos-de-prueba/src/montaje.ts` y los montajes de prueba de los módulos siguen cortando solo en `?` en el `instance` de sus errores. No son la API.

### Verificación

- **En rojo antes del código:** 19 de los 27 tests nuevos por la red, y los de la función, que no existía. Los otros 8 ya pasaban: los de `?` solo o antes del `#`, y los dos que fijan lo que no cambia. No cambió ningún assert existente.
- En verde, por separado: `pnpm lint`, tipos, `pnpm limites`, `pnpm trazabilidad` y Vitest con `--maxWorkers=2` sobre `plataforma/identidad` y `apps/api` (32 archivos, 494 tests) y `apps/worker`.
- **Rojo ajeno:** en `apps/datos-de-prueba`, 8 tests de `cargar.test.ts` esperan que su bucket no exista y en el MinIO compartido de esta máquina ya existe. Fallan igual sin este cambio.
- **Con la auditoría real,** a mano, con una prueba que no quedó en el repo: la API completa contra PostgreSQL guardó `/api/exportacion` en los tres casos que llegan a la ruta, respondió 400 al cuarto y la cadena verificó íntegra. Se conectó con la dueña de la base, no con `crm_app`; el módulo no usa la base.
- **Sin hacer:** `pnpm verificar` entero, con cobertura, queda para el CI; la revisión independiente, para la sesión de revisión. No se tocaron pantallas: sin Playwright.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** media
- **Qué cambió:** cuando la auditoría registra el uso de una ruta reservada o una consulta de la CNRT, guarda solo el camino de la dirección. Antes, si el pedido separaba la consulta con `#` o traía la dirección completa con el servidor, eso también quedaba guardado. Lo mismo en la respuesta de un acceso rechazado (401 y 403). No cambió ningún assert de los tests que ya existían.
- **Por qué es sensible:** un filtro puede llevar el nombre de una persona (Ley 25.326) y la auditoría no se puede corregir (contrato 24.3.3). Los navegadores no mandan la dirección así: hace falta armar el pedido a mano y, para que quede en la auditoría, tener permiso en la ruta.
- **Qué mirar:** la auditoría ya no guarda a qué servidor decía ir el pedido ni la consulta en ninguna forma, solo el camino, la ruta, el método, el usuario y la hora. ¿Alcanza para reconstruir quién vio qué?
- **Si está mal:** se vuelve atrás en `plataforma/identidad/src/direccion.ts`, un solo lugar. Lo que no se guardó mientras tanto no se recupera. Si en cambio quedara un dato de una persona dentro del camino, no se puede sacar de la auditoría.
