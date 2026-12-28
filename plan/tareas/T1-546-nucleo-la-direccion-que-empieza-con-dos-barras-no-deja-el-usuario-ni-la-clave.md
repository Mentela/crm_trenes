---
id: T1-546
titulo: Núcleo: la dirección que empieza con dos barras no deja el usuario ni la clave
etapa: 1
modulo: plataforma/nucleo
estado: hecha
depende: [T1-538, T1-539]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

`soloElCamino` ([T1-537](T1-537-nucleo-el-codigo-de-un-error-y-el-camino-de-una-direccion-sin-datos.md)) saca el servidor, el usuario y la clave solo si la dirección trae esquema (`http://…`). Con `//usuario:clave@servidor/camino`, la clave queda en el log de la API y en el `instance` del 404. Se comprobó por la red en [T1-538](T1-538-api-el-log-no-lleva-el-servidor-de-la-direccion-y-una-plantilla-que-no-se-lee-frena-la-escritura.md); en la auditoría no quedó, porque esa dirección no coincide con ninguna ruta. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Si la dirección empieza con `//` y lo que sigue, hasta la primera `/`, `?` o `#`, tiene una `@`, `soloElCamino` saca el servidor entero y deja solo el camino. Vale con usuario y clave y con usuario solo.
- `//crm.ejemplo/exportacion`, sin `@`, queda igual que hoy. Una `@` que está en el camino o en la consulta tampoco cambia el resultado del camino. Los tests de `direccion.test.ts` del núcleo y de identidad pasan sin tocarlos.
- Test en el núcleo con esos casos, y también una clave con `@`, una dirección sin camino y una larga, que no tarde más que en proporción a su largo.
- El test por la red de T1-538 (`apps/api/src/direccionDeUnPedido.test.ts`) pasa sin tocarlo. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 4; contrato 24.3.3; REQ-PLA-003.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- El cambio alcanza de una vez a la API y a identidad, que usan la misma función.
- Pedida por la sesión de revisión en la PR #561, 2026-12-28.

### Qué se hizo (2026-12-28)

- **`soloElCamino`** (`plataforma/nucleo/src/direccion.ts`): la expresión que saca el servidor vale también cuando la dirección empieza con `//` y lo que sigue, hasta la primera `/`, `?` o `#`, tiene una `@`. Con `//usuario:clave@servidor/camino?x=1` queda `/camino`; sin camino queda `/`.
- `//crm.ejemplo/exportacion` queda igual, y también una `@` que está en el camino o en la consulta.
- La toman de una vez la API (log e `instance`) e identidad (auditoría e `instance`), sin tocarlas. Ninguna ruta empieza con `//`: lo que se saca nunca es parte de un camino que se atienda.
- El núcleo no tiene `SPEC.md`, y lo que dicen `docs/arquitectura.md` y el de identidad sigue valiendo: no se tocaron.

### Lo que se probó por la red

Un socket contra la API escuchando, como `crm_app`, con una prueba que no quedó en el repo: `direccionDeUnPedido.test.ts` ya manda `//usuario:clave@servidor/…` y compara con lo que da el núcleo, así que junto con los tests nuevos exige que la clave no quede. Todas responden 404 y ninguna queda en la auditoría.

- `//usuario:clave@servidor/salud`, con usuario solo, con una `@` en la clave (`cl@ve`), sin camino y con consulta: ni el usuario, ni la clave, ni el servidor quedan en el log ni en la respuesta.

### Límites: la clave, o una parte, todavía queda en el log y en el `instance`

Ya eran así. La regla de esta tarea no los alcanza y no se inventó otra:

- **Una clave con `/`, `?` o `#` sin codificar.** El servidor termina ahí. `//usuario:cl/ave@servidor/x` no tiene `@` antes de la primera `/`: queda entera. Con `?` o `#` queda `//usuario:cl`, la primera parte de la clave. Con esquema, `http://usuario:cl/ave@servidor/x` deja `/ave@servidor/x` (T1-537).
- **Tres barras o más** (`///usuario:clave@servidor/x`): el servidor está vacío y el resto es camino. Queda entera.
- **Una barra y una barra invertida** (`/\usuario:clave@servidor/x`): no empieza con `//`. Queda entera. Con dos barras invertidas adelante, Node la rechaza con un 400 y no queda en el log.
- **`%40` en lugar de `@`** (`//usuario:clave%40servidor/x`): no hay una `@`. Queda entera.
- **`//usuario:clave@…` después de otro servidor** (`http://servidor//usuario:clave@otro/x`): se saca solo el primero; el resto es camino.
- Sin barras adelante (`usuario:clave@servidor/x`), como antes. Y si el enrutador no sabe leer la dirección (`…/%zz`), el 400 propio de Fastify la repite en `message`: la ve solo quien la mandó y no queda en el log (T1-538).

### Tests y verificación

- **En rojo antes del código:** los ocho casos sin esquema con usuario y la dirección larga llena de `@`. Los que piden que el camino no cambie ya andaban.
- **Tiempo:** con uno, dos, cuatro y ocho millones de caracteres crece en proporción (ocho millones, menos de 20 ms). El test usa un millón y un margen de un segundo; con una expresión que retrocede tardaría minutos.
- No cambió ningún assert existente: los casos nuevos se agregaron al test del núcleo; el de identidad y el de la API pasan sin tocarlos.
- En verde, con Node 24: `pnpm lint`, `pnpm typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest sobre `plataforma/nucleo`, `plataforma/identidad`, `apps/api` y `apps/worker` (65 archivos, 1005 tests). La corrida completa, con cobertura, queda para el CI.
- **Revisión:** dos revisores independientes y la sesión de revisión leyeron 580ef24f, sin hallazgos (PR #566).

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** media
- **Qué cambió:** si alguien escribe un usuario y una clave en la dirección de un pedido sin poner `http:` (`//usuario:clave@servidor/camino`), ya no quedan en el registro técnico ni en la respuesta del error: queda solo el camino. Con `http:` ya era así. No cambió ningún assert de los tests que ya existían.
- **Por qué es sensible:** la misma función decide qué dirección guarda la auditoría, que no se puede corregir (contrato 24.3.3), y qué datos quedan en los registros (Ley 25.326, art. 4).
- **Qué mirar:** quedan formas mal escritas en las que la clave todavía se ve en el registro técnico: con tres barras adelante, con una barra invertida, con `%40` en lugar de `@` o con una `/` dentro de la clave. Ninguna llega a la auditoría, porque no coinciden con ninguna ruta. ¿Se aceptan, o el registro técnico no tiene que guardar la dirección cuando no coincide con ninguna ruta?
- **Si está mal:** el registro técnico y el error mostrarían un camino sin su primera parte cuando la dirección empieza con `//` y lleva una `@`; lo que guardan las consultas auditadas no cambia, porque ninguna ruta empieza así. Revertir la PR vuelve al comportamiento anterior y no toca la base.
