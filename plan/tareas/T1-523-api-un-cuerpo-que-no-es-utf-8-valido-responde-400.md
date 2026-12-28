---
id: T1-523
titulo: API: un cuerpo que no es UTF-8 válido responde 400
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-520]
requisitos: [REQ-PLA-001, REQ-PLA-003]
requiere_humano: false
---

## Objetivo

Un cuerpo JSON escrito en otra codificación se guarda cambiado y sin aviso. La sesión de revisión lo probó: con «Razón» en Latin-1, la API responde 201 y guarda la palabra con un carácter de reemplazo (U+FFFD) en lugar de la «ó». Es el mismo daño que cierra [T1-520](T1-520-api-un-texto-que-la-base-no-admite-responde-422-en-todos-los-modulos.md), por otra vía: al leer el cuerpo, los bytes que no son UTF-8 se reemplazan antes de que el control de textos los vea. Los registros después no se editan (contrato 24.3.3). **Tiene que estar antes de cargar datos reales, de cualquier módulo,** sobre todo si los carga un programa y no las pantallas.

## Criterio de aceptación

- Un cuerpo JSON con bytes que no son UTF-8 válido responde 400 en todas las rutas, sin guardar nada en las tablas, la auditoría ni el outbox. El error dice qué pasa y no repite lo recibido, tampoco en el log.
- Va en el mismo orden que el 400 de un JSON mal escrito: sin permiso sigue siendo 401 o 403, y los topes de tamaño y de subidas no cambian.
- Un cuerpo que trae de verdad el carácter U+FFFD, bien escrito en UTF-8, se acepta.
- Un cuerpo que declara otra codificación en `Content-Type` no se guarda cambiado: se rechaza, y la nota dice con qué código.
- La nota dice qué pasa hoy con esos bytes en la dirección y en la consulta. Si alguno llega cambiado a la base, también se rechaza.
- Un cuerpo grande no se lee dos veces ni ocupa el doble de memoria sin necesidad: la nota lleva la medición.
- Tests por ruta, vistos en rojo antes, con Latin-1, una secuencia cortada al final y una inválida en el medio. El OpenAPI no cambia, salvo que falte el 400. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 24.3.3; RFC 8259, 8.1 (JSON se intercambia en UTF-8); REQ-PLA-001 y REQ-PLA-003.

## Notas

- Prioridad media. Ya pasaba antes de T1-520.
- Pedida por la sesión de revisión en la PR #535, 2026-12-25.

### Plan

1. Los tests, vistos en rojo: una ruta de prueba, el recorrido de todas las rutas y un módulo real.
2. Mirar los bytes en el lector de JSON, sin reescribirlo.
3. La dirección y la consulta: probar qué pasa hoy y rechazar lo que llegue cambiado a la base.
4. Medir con el cuerpo más grande, antes y después.

### Qué se hizo

- **El cuerpo** se mira en `apps/api/src/entradasEnUtf8.ts`. Si tiene bytes que no son UTF-8 válido, responde 400 `cuerpo-no-utf-8`. Vale para toda ruta de la API, declare o no un cuerpo.
- **El lector de JSON no se reescribió.** Fastify sigue juntando el cuerpo, con su tamaño máximo y su `Content-Length`, a partir del flujo que dejan los topes y los relojes. Después se miran los bytes y el texto pasa al mismo lector de JSON de Fastify. `apps/api/src/topesAntesDeParsear.ts` no cambió.
- **El orden** es el del JSON mal escrito: después del 401, el 403, el 429 y el 413; antes del permiso que comprueba un módulo, del 422 y de la forma. El lugar del tope en curso se devuelve.
- **Un módulo no puede poner otro lector de JSON encima:** la API no arranca.
- **OpenAPI:** se agregó el 400 en 44 rutas `GET` con consulta que no lo declaraban, aunque ya podían responderlo. Las que lo declaran quedan igual, y todas las rutas con cuerpo ya lo tenían; un test exige las dos cosas. El 415 no estaba declarado y sigue sin estarlo.

### Qué responde cada caso

- **Latin-1, una secuencia cortada, una inválida en el medio, UTF-16 con BOM o con acentos del español:** 400 `cuerpo-no-utf-8`.
- **UTF-16 sin BOM y sin acentos:** 400 `http-400`, como antes. Sus ceros son UTF-8 válido, pero no es JSON.
- **`Content-Type` con otro `charset`** (`iso-8859-1`, `utf-16`, `us-ascii`, vacío): 415 `http-415`, aunque los bytes sean UTF-8 válido. Si el parámetro se repite, todos tienen que decir UTF-8. Se aceptan `utf-8` y `utf8`, con o sin comillas y en mayúsculas o minúsculas. Un cliente que hoy mande otro valor con texto simple funcionaba y deja de funcionar.
- **BOM de UTF-8:** se acepta y se ignora, como antes.
- **U+FFFD bien escrito,** en bytes o como `\ufffd`: se acepta.
- **Rutas sin cuerpo declarado** (las 13 de la T1-520): también 400 y 415. Ya leían el cuerpo que les mandaran, y respondían 400 a un JSON mal escrito.
- **Una dirección que no existe:** con el cuerpo mal codificado responde 400 o 415 en vez de 404, porque el cuerpo se lee antes. Con un cuerpo bien escrito sigue en 404.
- **`text/plain`:** tiene su propio lector, que no se tocó. Toda ruta con cuerpo responde 400, porque ninguna acepta un texto solo.
- **Un `GET` con cuerpo:** Fastify no lo lee.

### La dirección y la consulta

Se probó por la red, antes del cambio:

- **Bytes sin codificar** en la dirección o en la consulta (`Razón` sin `%`): Node responde 400 y no llegan a la API.
- **`%F3` en el camino:** el enrutador responde 400 antes de elegir la ruta. No llega a la base ni a la auditoría. Esa respuesta no es `application/problem+json` y repite la dirección; ya era así y no se tocó.
- **`%F3` en la consulta:** no se decodificaba y se usaba el texto `%F3` tal cual. Llegaba a la base en un caso: `GET /sucesos/plan-de-respuesta/capacitaciones/exportacion` guarda el filtro `empresa` en la auditoría. En las demás, el filtro no encontraba nada.
- **Ahora** toda ruta que declara una consulta responde 400 `consulta-no-utf-8`. Alcanza también a un `%` suelto (`?empresa=100%`), que antes se tomaba como texto: en el camino ya era 400. Se comprueba en el mismo lugar que el 422 de la T1-520, justo antes. Ninguna ruta que escribe declara una consulta; un test lo exige.
- **La dirección con `#`** (lo encontró la revisión de seguridad): el enrutador corta la consulta en el primer `?` o `#`, y el control buscaba solo `?`. Con `#texto=%F3`, un pedido armado a mano lo salteaba. Ahora la corta en el mismo lugar.
- **Ya pasaba antes:** con `#`, la respuesta de error y el log de la API repetían la consulta entera, porque la cortaban solo en `?`. Ahora los cinco lugares de `apps/api` usan una sola función (`src/direccion.ts`), también el modo degradado, que para los demás pedidos hace lo mismo. **Queda uno fuera de este módulo:** `plataforma/identidad/src/plugin.ts` guarda en la auditoría la dirección de una ruta reservada con lo que siga al `#`. Hace falta un usuario con permiso que arme el pedido a mano. Se propone como otra tarea.
- **El modo degradado con `#` quedó probado** (`apps/api/src/modoDegradado.test.ts`): por la red, una lectura y una escritura responden el mismo 503 y no repiten la consulta. El test falla si la respuesta de la lectura deja de usar la función de `src/direccion.ts`. En la lectura previa a una escritura ese cambio no se nota, porque `app.inject` descarta lo que sigue al `#`.

### Los controles de Fastify

Un test hace el mismo pedido a la API y a un Fastify sin nada nuestro, y exige el mismo código de error en los dos: cuerpo vacío, JSON mal escrito, `__proto__` (también escapado), `constructor.prototype`, tamaño, `Content-Length` de más y de menos, y tipo de contenido desconocido.

### Medición

Cuerpo de 127 MiB por la red (el `bodyLimit` mayor es de 128 MiB), con el cliente en otro proceso y cinco pedidos seguidos, dos rondas de cada uno. Node 22.23, 4 núcleos. Servidor Fastify solo con el lector, sin los topes, que no cambiaron. Pico de memoria del proceso (RSS):

| Cuerpo | Antes | Después |
| --- | --- | --- |
| Base64 | 551 a 785 ms, 584 a 676 MiB | 558 a 841 ms, 587 a 656 MiB |
| Todo con acentos | 1.057 a 1.488 ms, 491 a 586 MiB | 1.040 a 1.340 ms, 511 a 583 MiB |

La diferencia está dentro de la variación entre pedidos. Mirar los bytes tarda de 17 a 23 ms, sin copiarlos. El cuerpo no se decodifica dos veces.

### Límites

- Un texto en Latin-1 cuyos bytes también son UTF-8 válido no se puede distinguir: «Ã³» en Latin-1 se lee como «ó». Tampoco un texto que el cliente ya mandó dañado, escrito en UTF-8.
- Un archivo en base64 no se mira por dentro: es texto simple.
- Un pedido rechazado cuenta en la ventana de subidas del usuario, como uno con un JSON mal escrito.

### Verificación

- **En rojo antes del código:** fallaron 33 de los 52 tests de los dos archivos, en su primera versión. En el recorrido de las 198 rutas que leen un cuerpo fallaron los 792 pedidos (cuatro por ruta). El alta de una persona del plan de respuesta respondió 201 y guardó «Raz�n»; quitando el control, la edición también, con 200.
- **El recorrido** está en `apps/api/src/textosNoAdmitidos.test.ts` y tarda unos 2 segundos. Compara todas las filas de todas las tablas antes y después. Lo único que se escribe es el uso de las rutas reservadas, que la identidad audita antes de leer el cuerpo, como con un 422 (T1-520). No cambió ningún assert que ya estaba.
- Por separado, en verde: `pnpm lint`, `pnpm typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest con `--maxWorkers=2` sobre `apps/api` (25 archivos, 302 tests). La corrida completa del repo, con cobertura, queda para el CI. No se tocaron pantallas: sin Playwright.
- **Revisión:** código y seguridad, por separado y en contexto limpio. Un hallazgo bajo, el del `#`, resuelto en esta misma PR.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** alta
- **Qué cambió:** la API rechaza, en todos los módulos, un pedido cuyo cuerpo no está en UTF-8 (400) o declara otra codificación (415), y una consulta de la dirección que no se puede leer como UTF-8 (400). Además, la respuesta de error, el log y el modo degradado cortan la consulta en el primer `?` o `#`, como el enrutador. La auditoría no cambió. El tema es el más cercano de la lista: ninguno habla de la entrada de datos. No cambió ningún assert de los tests que ya existían.
- **Por qué es sensible:** toca `apps/api/src/app.ts`, el lector del cuerpo de todas las rutas y una línea del modo degradado, que no cambia para un pedido sin `#`. Antes, «Razón» escrita en Latin-1 se guardaba con un carácter de reemplazo y sin aviso, en registros que después no se editan (contrato 24.3.3).
- **Qué mirar:** un programa que cargue datos y declare otra codificación recibe un rechazo, aunque su texto no tenga acentos. ¿Está bien exigirle UTF-8, en vez de convertirle el texto?
- **Si está mal:** el control del cuerpo se saca quitando una línea de `apps/api/src/app.ts`, y el de la consulta, una de `apps/api/src/controlDeTextos.ts`. Los pedidos vuelven a leerse como antes. Lo rechazado no se guardó: hay que volver a mandarlo.
