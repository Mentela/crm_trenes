---
id: T1-520
titulo: API: un texto que la base no admite responde 422 en todos los módulos
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-519]
requisitos: [REQ-PLA-001, REQ-PLA-003]
requiere_humano: false
---

## Objetivo

Un texto con U+0000 responde 500 en sucesos, ambiente, bienes, STC, peaje y tráfico (los lugares están en la nota de [T1-513](T1-513-acceso-un-texto-con-un-caracter-nulo-responde-422.md)). Uno con un surrogate sin pareja puede ser peor: en una columna de texto se guarda cambiado y sin aviso, en registros que después no se editan (contrato 24.3.3). **Tiene que estar antes de cargar datos reales de sucesos.**

## Criterio de aceptación

- El control de `@crm/nucleo` ([T1-519](T1-519-nucleo-la-funcion-que-dice-que-textos-no-admite-la-base.md)) se monta una sola vez en la API, para las rutas de todos los módulos. Va después de la identidad: sin permiso sigue siendo 401 o 403.
- Un test recorre las rutas de todos los módulos según sus esquemas, exportación incluida: cada campo de texto con uno de estos caracteres responde 422 y nombra el campo. Una ruta nueva queda cubierta sin sumar código.
- Si el esquema de una ruta usa algo que el control no recorre, el test falla.
- No se guarda nada en las tablas, la auditoría ni el outbox.
- El OpenAPI declara el 422 donde corresponde. Los asserts existentes no se aflojan. Si uno exige 400 para un campo con patrón o lista cerrada con uno de estos caracteres, la nota dice qué exigía y qué exige. `pnpm verificar` en verde.

## Fuentes

- Contrato 24.3.3; REQ-PLA-001 y REQ-PLA-003.

## Notas

- Las rutas que reciben archivos no pasan por acá: la nota dice qué control tiene el nombre del archivo.
- Pedida por la sesión de revisión en la PR #531, 2026-12-25.

### Plan

1. El test que recorre todas las rutas según sus esquemas, visto en rojo.
2. El control montado una vez en `apps/api`, con su revisión al arrancar.
3. El orden con lo que ya corre: identidad, topes, forma, modo degradado, auditoría y log.
4. OpenAPI. Prueba de unión con las ramas abiertas, sin subirla.

### Qué se hizo

- **El control** está en `apps/api/src/controlDeTextos.ts` y vale para toda ruta que se registre en la API, de un módulo o no. Responde 422 `texto-no-admitido` con cada campo.
- **Al arrancar** revisa cada ruta y cada entrada. Si un esquema usa algo que el control no sabe recorrer, la API no arranca y el error dice la ruta y la entrada: «La ruta POST /x no se puede montar, por el cuerpo…». Tampoco arranca si un módulo reemplaza los ganchos de su ruta y saca el control.
- **El orden:** identidad (401 y 403), topes de subidas y lectura del cuerpo (429 y 413), comprobación de permiso propia de la ruta, este control (422), forma (400), modo degradado (503) y caso de uso. Se suma al final de la `preValidation` de cada ruta y no como gancho de la raíz, porque el alta de tráfico comprueba ahí quién puede registrar: con un gancho de la raíz habría respondido 422 antes que su 403 o su 404. Lo que un módulo comprueba dentro del caso de uso sigue yendo después, como ya pasaba con el 400.
- **No repite lo recibido.** Si el texto vino en la dirección, `instance` lleva la plantilla de la ruta (`/sucesos/:id`) y el log también. Los demás errores no cambian.
- **OpenAPI:** toda ruta que declara una entrada tiene su 422. La que ya declaraba el módulo queda igual.

### Qué comprueba el test de todas las rutas

`apps/api/src/textosNoAdmitidos.test.ts` tarda unos 15 segundos. Pide como un concesionario con los dos roles reservados, que tiene permiso en todas.

- **379 rutas, 371 con campos.** Son 2.475 pedidos, uno por campo y carácter: 206 en la dirección, 405 en la consulta y 1.864 en el cuerpo. El test exige un mínimo de cada número y que todos los módulos aporten. Los campos salen de un recorrido propio del test, no del que usa el control.
- **Nada guardado:** compara todas las filas de todas las tablas, con su versión, antes y después. La única escritura es la que ya hacía la identidad en las rutas reservadas (ver «Límites»).
- **Claves sin declarar:** todo objeto del cuerpo y de la consulta, en cualquier nivel, tiene `additionalProperties: false` o un esquema. Hoy todos cumplen.
- **Rutas que escriben sin declarar un cuerpo:** son 13, con su nombre en `SIN_CUERPO` (la nota de la T1-519 cuenta 12, solo `POST` y `PATCH`; la otra es un `DELETE`). Ninguna lo usa.
- **Rutas que no declaran la consulta o la dirección:** tampoco las usan. Se comprueba de dos maneras en toda ruta a la que le falte una entrada, `GET` incluidos: se la pide sin la validación de la forma, para que llegue siempre al manejador, con esa parte cambiada por una que avisa si alguien la lee; y se busca `request.body`, `request.query` o `request.params` en el código del manejador.
- **Por fuera de los módulos** la API monta la salud y el OpenAPI. También tienen el control; no reciben nada.

### Archivos

- Hoy ninguna ruta recibe un archivo como bytes, flujo o multipart: van en base64 dentro del JSON. El control mira ese texto como cualquier otro, una pasada, y no lo decodifica.
- El nombre del archivo viaja como un campo más del JSON (`nombreDeArchivo` en las evidencias de sucesos, `nombre` en las fotos de bienes), así que tiene este mismo control.
- Si una ruta futura recibe bytes o un flujo, el control no los lee ni los recorre. Un test lo comprueba.

### Límites

- **La auditoría de las rutas reservadas** y de las consultas de la CNRT se escribe en la identidad, antes de este control: un pedido rechazado con 422 queda registrado con la dirección pedida, como ya quedaba con un 400. Si el texto vino en la dirección, el registro lo lleva codificado (`%00`). No se cambió: es la constancia del acceso.
- **Un cursor no se mira por dentro:** es un texto codificado. Los listados que lo decodifican comprueban su forma, salvo uno: `GET /red/tramos` responde 500 con un cursor armado a mano que lleva U+0000 en el ramal (`modulos/red-ferroviaria/src/aplicacion/lecturas.ts`:195). Es una lectura y no guarda nada. Se probó; ya pasaba. Se propone una tarea para red ferroviaria.
- En la dirección, un surrogate suelto no se puede escribir en UTF-8 válido: responde 400 en el camino, y en la consulta se toma como un valor que no existe.
- Un pedido rechazado con 422 cuenta en la ventana de subidas del usuario, como uno rechazado con 400. El lugar en curso se devuelve.

### Lo que cambia para quien ya usa la API

- Red ferroviaria responde 422 donde respondía 400 por estos textos. Lo mismo pasa en los demás módulos con un campo con patrón o lista cerrada.
- No cambió ningún assert de los tests que ya existían. Los de red que exigen 400 montan solo su módulo, sin este control, y siguen valiendo para él.
- Acceso sigue con su gancho propio hasta la [T1-521](T1-521-acceso-usa-el-control-de-textos-comun.md). Corre antes que el común, así que responde uno solo. El test exige en acceso el mismo código, título, detalle, `instance` y campos que en los demás.

### Verificación

- **En rojo antes del código:** de los 2.475 pedidos, 2.347 no respondían lo esperado; 126 respondieron 500. Con el control quitado fallan 11 de los 17 tests nuevos; los otros 6 comprueban lo que no depende de él.
- **Unión de prueba con las ramas abiertas** (sin subir), sobre `d9d09ac`: T1-400 (`a6bf429`), T1-404 (`ac09c3f`), T1-451 (`d25a535`), T1-499 (`d6cc5e5`), T1-501 (`fbcdd2a`) y T1-508 (`5a6a243`). Se unen sin conflictos, la API arranca y pasan el test de todas las rutas y el de la composición. Quedan 380 rutas, 372 con campos.
- Por separado, en verde: `pnpm lint`, `pnpm typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest con `--maxWorkers=2` sobre `apps/api` (24 archivos, 253 tests). La corrida completa del repo, con cobertura, queda para el CI. No se tocaron pantallas: sin Playwright.
- **Revisión:** la hizo quien escribió el código, con los criterios de código y de seguridad. En esta sesión no había subagentes, así que falta una lectura en contexto limpio.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** alta
- **Qué cambió:** la API rechaza con 422, en todos los módulos, un texto que la base no puede guardar tal como llegó, y dice en qué campo está. Al arrancar revisa que ese control cubra cada ruta; si alguna queda sin cubrir, no arranca. La auditoría no cambió. El tema es el más cercano de la lista: ninguno habla de la entrada de datos. No cambió ningún assert de los tests que ya existían.
- **Por qué es sensible:** toca el arranque de la API y la entrada de todas las rutas. Antes, uno de estos caracteres daba un error interno o se guardaba cambiado y sin aviso, en registros que después no se editan (contrato 24.3.3).
- **Qué mirar:** cuando alguien usa una ruta reservada y su pedido se rechaza por uno de estos textos, el acceso igual queda en la auditoría, con la dirección que pidió. ¿Está bien que quede, como ya pasaba con cualquier pedido mal hecho?
- **Si está mal:** el control se saca quitando una línea de `apps/api/src/app.ts` y los pedidos vuelven a responder como antes. Lo que ya quedó en la auditoría no se puede borrar.
