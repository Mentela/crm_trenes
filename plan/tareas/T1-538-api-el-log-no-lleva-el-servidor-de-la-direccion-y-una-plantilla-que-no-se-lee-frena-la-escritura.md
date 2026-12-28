---
id: T1-538
titulo: API: el log no lleva el servidor de la dirección, y una plantilla que no se lee frena la escritura
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-526, T1-537]
requisitos: [REQ-STC-002, REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Dos restos de las PR #547 y #549. `sinConsulta` (`apps/api/src/direccion.ts`) saca la consulta pero deja el esquema y el servidor: si alguien escribe un usuario y una clave en la dirección, quedan en el log y en la respuesta del error. Y `recursoDe` (`apps/api/src/modoDegradado.ts`) no reconoce una plantilla con `*` o como `pl-:id`: la toma por un alta y no comprueba de qué línea es el recurso.

## Criterio de aceptación

- El log (`log.ts`) y el `instance` de los errores (`app.ts`, `modoDegradado.ts`) usan la función de `@crm/nucleo` (T1-537). Con `http://usuario:clave@servidor/camino?x=1` queda solo `/camino`, con test en los tres lugares.
- El modo degradado sigue cortando la consulta donde la corta el enrutador (T1-523 y T1-526): sus tests pasan sin tocarlos.
- En `recursoDe`, si la plantilla lleva `:` o `*` y no se pudo armar el recurso, lanza el error: la escritura no pasa. Test de `*` y de `pl-:id`. Hoy ninguna ruta es así.
- Un alta, sin `:` ni `*`, sigue como hoy. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.7.2; ADR 0019; Ley 25.326, art. 4; REQ-STC-002 y REQ-PLA-003.

## Notas

- **Sensible, prioridad media:** toca el freno del modo degradado. Lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Pedida por la sesión de revisión en las PR #547 y #549, 2026-12-28.

### Qué se hizo (2026-12-28)

- **El log y el `instance`** usan `soloElCamino` de `@crm/nucleo`: `log.ts`, los dos manejadores de `app.ts` (error y ruta inexistente) y la respuesta del modo degradado. Se borró `sinConsulta`, que ya no usa nadie. `inicioDeLaConsulta` sigue en `direccion.ts`: la usa el control de la consulta en UTF-8 (`entradasEnUtf8.ts`).
- Una dirección absoluta sin camino (`http://servidor`) queda como `/`.
- **`recursoDe`** toma como recurso el primer segmento de la plantilla que lleva `:` o `*`. Si no lo sabe leer, lanza: 500, el motivo en el log y la escritura no pasa. Antes buscaba el primero que empieza con `:`, y a `/trafico/pl-:id/notas/:nota` le armaba una dirección que no existe: la lectura previa daba 404 y la escritura pasaba.
- Solo se comprueba si hay una línea degradada en el alcance del usuario, como todo el corte. Un alta sigue igual.

### Límites: lo que se probó por la red

Un socket contra la API escuchando, con el log en el nivel más detallado.

- **`//usuario:clave@servidor/camino`: la clave queda en el log y en el `instance`; en la auditoría, no.** La API responde 404 porque esa dirección no coincide con ninguna ruta, y sin ruta no se audita. El `url` del log y el `instance` son `//usuario:clave@servidor/camino`; la consulta sí se corta. No se corrige acá: va en el núcleo, con una regla para `//` seguido de un usuario y `@`, **en una tarea propia que falta crear**, así la toma también identidad. El test que exige que `//crm.ejemplo/exportacion` quede igual no cambia. El test de esta tarea compara con lo que dé `soloElCamino`: no hay que tocarlo después.
- **Un espacio adelante no llega a la aplicación, pero no porque se rechace:** el lector HTTP de Node lo saca y sigue. `GET  http://usuario:clave@servidor/salud` responde 200 y en el log queda `/salud`. **Un salto de línea o una tabulación sí los rechaza:** 400, sin pasar por la API. El límite que T1-537 anota para esos casos no se alcanza por la red.
- **Una dirección que el enrutador no sabe leer** (`//usuario:clave@servidor/%zz`, la absoluta con `#`, `ftp://…`) recibe un 400 propio de Fastify que repite la dirección en `message`. No pasa por nuestro manejador, no tiene `instance` y no queda en el log ni en la auditoría: solo la ve quien la mandó. Ya era así.
- **Con `LOG_LEVEL=trace`** Fastify registra los bytes de un pedido que Node no pudo leer, con sus encabezados, el token incluido. Por omisión es `info`, que no lo registra. Ya era así y no lo cubre esta tarea.

### Tests

- `direccionDeUnPedido.test.ts`: por un socket y con los módulos reales, el log y los tres `instance`, más los casos de arriba. `modoDegradadoPlantillas.test.ts`: rutas de prueba con `*`, `pl-:id`, `pl-:id/notas/:nota` y `:id.pdf`, un alta y un `*` después del recurso. Los dos se atienden como `crm_app`.
- **En rojo antes del código:** el del log y los dos del `instance` de `app.ts`, el de la dirección sin camino, el del espacio, el del `instance` del modo degradado y las tres plantillas nuevas (la escritura respondía 200). `:id.pdf`, el alta y el salto de línea ya andaban. El de `//usuario:clave@…` falló en esa pasada por un error del propio test, no del código.
- No cambió ningún assert existente; los del modo degradado (T1-523 y T1-526) pasan sin tocarlos.

### Verificación

- En verde: `pnpm lint`, `pnpm typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest sobre `apps/api` y `apps/worker` (53 archivos, 691 tests), con el almacén. La corrida completa, con cobertura, queda para el CI. No se tocaron pantallas: sin Playwright.
- La tarea pedía prioridad media. La sección va en alta porque `pr.mjs` lo exige para todo lo que toca el modo degradado o `app.ts`.
- **Revisión:** la hizo quien escribió el código. Falta la independiente, en la PR.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** Dos cosas. Si alguien escribe un usuario y una clave en la dirección de un pedido (`http://usuario:clave@servidor/…`), ya no quedan en el registro técnico ni en la respuesta del error: queda solo el camino. Y cuando una línea no tiene habilitado su sistema de control de trenes, un cambio que llega por una ruta de la que la API no sabe sacar a qué dato se refiere se rechaza; antes algunas de esas pasaban sin comprobar la línea. Hoy ninguna ruta es así: es una protección para las que se agreguen. No cambió ningún assert de los tests que ya existían.
- **Por qué es sensible:** Toca el freno que impide operar una línea sin un sistema con licencia vigente (contrato 7.7.2; ADR 0019) y qué datos quedan en los registros (Ley 25.326, art. 4).
- **Qué mirar:** Queda un caso sin cubrir: si la dirección empieza con `//usuario:clave@servidor`, sin `http:`, la clave todavía queda en el registro técnico y en la respuesta del error, aunque no en la auditoría. Se corrige en una tarea aparte. ¿Se puede esperar a esa tarea?
- **Si está mal:** Una ruta nueva de tráfico o de STC mal escrita respondería un error 500 mientras haya una línea frenada, en lugar de guardar; no se pierde nada guardado y se corrige escribiendo bien la ruta. Revertir la PR vuelve al comportamiento anterior y no toca la base.
