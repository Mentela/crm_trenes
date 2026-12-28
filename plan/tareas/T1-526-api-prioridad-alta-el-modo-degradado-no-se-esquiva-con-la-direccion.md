---
id: T1-526
titulo: API: prioridad alta: el modo degradado no se esquiva con la dirección
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-523]
requisitos: [REQ-STC-002, REQ-TRA-002]
requiere_humano: true
---

## Objetivo

En modo degradado (ADR 0019), la operación de STC y tráfico de la línea responde 503. Se puede esquivar escribiendo la dirección en forma absoluta: `PATCH http://x/trafico/decisiones-de-sistema/<id>` responde 200 y cambia la fila. Lo reprodujeron dos revisores de la PR #538; ya pasaba antes de esa PR. **Es condición de la primera toma de posesión** (contrato 7.7.2): hace falta un usuario con permiso, pero el corte no puede depender de cómo se escribe la dirección.

La causa: para una escritura por id, `recursoDe` (`apps/api/src/modoDegradado.ts`) corta la dirección recibida para leer antes el recurso. Con la forma absoluta arma otra, esa lectura no responde 200, y lo que no responde 200 se deja pasar.

## Criterio de aceptación

- El recurso se arma con la plantilla de la ruta y sus parámetros ya leídos (`request.params`), no con el texto de la dirección. Los parámetros se vuelven a codificar.
- Si la lectura previa responde 5xx, la escritura no pasa: 503. Si responde 404 o 403, contesta la ruta, como hoy: quien no tiene la línea en su alcance no se entera de la configuración del STC.
- Tests por la red y no solo con `app.inject`, vistos en rojo donde corresponda, con la dirección normal, la absoluta y una con `#`: con la línea degradada, 503 y nada escrito en las tablas, la auditoría ni el outbox; con otra línea, responde normal.
- Un test recorre todas las rutas de operación de STC y tráfico con parámetros, para que una nueva quede cubierta sola.
- La nota dice si alguna otra parte de `apps/api` decide con el texto de la dirección. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.7.2; [ADR 0019](../../docs/adr/0019-modo-degradado-del-stc-en-el-arranque.md); RFC 9112, 3.2.2 (un servidor tiene que aceptar la forma absoluta).

## Notas

- Lleva la sección «Para la revisión final» con prioridad alta, tema 5 (STC y sistema de tráfico).
- Pedida por la sesión de revisión en la PR #538, 2026-12-25.

### Qué se hizo

- **El recurso** se arma con la plantilla de la ruta y sus parámetros ya leídos (`recursoDe`, `apps/api/src/modoDegradado.ts`), vueltos a codificar. El texto de la dirección ya no interviene en el corte.
- **La lectura previa:** con 200 se mira la línea, como antes. Con 404 o 403 contesta la ruta, como antes. **Con cualquier otra respuesta la escritura no pasa:** 503 `linea-no-comprobada`, que no nombra ninguna línea ni dice qué falló. La tarea lo pedía para los 5xx; se extendió a lo demás porque un token que vence mientras llega el cuerpo (la constancia puede pesar 20 MB) da 401 en esa lectura, y la escritura también pasaba.
- **Es un código nuevo** y no `stc-no-habilitado`, porque no se sabe si la línea es una de las que no pueden operar. Solo puede aparecer si hay una línea degradada en el alcance del usuario. Ninguno de los dos figura en el OpenAPI; el que ya estaba tampoco figuraba.
- **Una plantilla que `recursoDe` no sabe leer** (`:id.pdf`) da error y la escritura no pasa. Hoy no hay ninguna.
- No cambian el ADR 0019, qué rutas se cortan ni para quién.

### Tests

- Archivo nuevo, `apps/api/src/modoDegradadoPorLaRed.test.ts`: por la red y atendido como `crm_app`, con diez maneras de escribir la dirección (normal, cuatro absolutas, tres con `#`, dos codificadas). Con la línea degradada, 503 y ni una fila nueva ni cambiada en STC, tráfico, la auditoría y el outbox. Con otra línea, el cambio responde 200; la comunicación se prueba con una versión vieja, que la ruta contesta con 409, para no depender del almacén de archivos.
- **El recorrido** saca las rutas de la API armada: todas las de `/stc` y `/trafico` con parámetros, salvo la configuración. Una ruta nueva de una colección que ya está queda cubierta sola. Una colección nueva hace fallar el test, con el nombre de la ruta, hasta sumarle un recurso de ejemplo. Hoy son la lectura, el cambio y la comunicación de una decisión de tráfico.
- **En rojo antes del código:** 14 de los 35. Las cuatro formas absolutas cambiaron la fila con 200, y el pedido de pasar una decisión de otra línea a la degradada llegó al caso de uso, que respondió 409 solo porque esa línea ya tenía la suya. Con la lectura previa en 500, 502, 503, 504, 401, 429, 400 y 204, la escritura pasó.
- **Con `#` no falló nada:** no esquivaba el corte. La tarea T1-523 ya corta ahí y `app.inject` descarta lo que sigue. Queda probado para que no vuelva.
- **Reglas rotas a propósito,** de a una: no volver a codificar el parámetro, frenar solo los 5xx, no dejar pasar el 404 y el 403, y sacar `/trafico` del corte. Las cuatro hacen fallar tests.
- No cambió ningún assert de los tests que ya existían.

### Otras partes de `apps/api` que miran el texto de la dirección

- **Deciden con él: una sola,** `exigirConsultaEnUtf8` (`src/entradasEnUtf8.ts`), que rechaza una consulta mal codificada. Busca el primer `?` o `#`, y eso da lo mismo con la forma absoluta: se probó por la red que la rechaza igual. No hace falta cambiarla. La forma absoluta con `#` la rechaza antes el enrutador (400).
- **Solo lo muestran:** el campo `instance` de los errores (`src/app.ts` y el modo degradado) y el log (`src/log.ts`). Los topes de subidas, la auditoría y el OpenAPI usan la plantilla de la ruta.
- **Queda afuera, no lo pide la tarea:** con la forma absoluta, `instance` y el log repiten también el servidor, y un usuario y clave si alguien los escribe ahí (`http://usuario:clave@servidor/…`). En las rutas reservadas, `plataforma/identidad/src/plugin.ts` guarda esa dirección en la auditoría, igual que lo que sigue al `#` (nota de la T1-523). Conviene resolver las dos cosas en la misma tarea.

### Límite

- Una ruta de escritura por id que no tenga su `GET`, o cuya respuesta no traiga la línea, no se corta: ya lo dice el ADR 0019. Ahora el recorrido falla si aparece una.

### Verificación

- Por separado, en verde: `pnpm lint`, `pnpm typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest con `--maxWorkers=2` sobre `apps/api`, `apps/worker`, `modulos/trafico` y `modulos/stc` (74 archivos, 934 tests). Once archivos que usan el almacén fallaron en la primera pasada por falta de su configuración y pasaron al repetirlos con MinIO. La corrida completa, con cobertura, queda para el CI. No se tocaron pantallas: sin Playwright.
- **Revisión:** la hizo quien escribió el código. Falta la independiente, en la PR.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** Cuando una línea no tiene habilitado su sistema de control de trenes, la API no deja cambiar sus datos de tráfico. Ese freno se podía esquivar escribiendo la dirección del pedido de otra manera; ahora no depende de cómo se escriba. Además, si la API no puede comprobar de qué línea es el dato, no guarda el cambio y pide reintentar; antes lo dejaba pasar. No cambió a qué líneas ni a qué personas alcanza el freno. No cambió ningún assert de los tests que ya existían.
- **Por qué es sensible:** Es el control que impide operar una línea sin un sistema con licencia vigente (contrato 7.7.2; ADR 0019), y es condición de la primera toma de posesión. Para esquivarlo hacía falta un usuario con permiso de escritura.
- **Qué mirar:** Si la comprobación de la línea falla mientras hay una línea frenada, tampoco se puede guardar un cambio de las otras líneas hasta que se recupere. ¿Está bien preferir eso a dejar pasar un cambio sin comprobar?
- **Si está mal:** Un cambio legítimo de tráfico puede quedar rechazado con un 503. No se pierde nada guardado: se vuelve a mandar. Revertir la PR vuelve al comportamiento anterior, con el freno esquivable; no toca la base.
