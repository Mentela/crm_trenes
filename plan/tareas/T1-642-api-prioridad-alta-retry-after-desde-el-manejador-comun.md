---
id: T1-642
titulo: API: prioridad alta: el manejador común pone `Retry-After` en todo error que diga cuánto esperar
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-640]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Con [T1-640](T1-640-auditoria-prioridad-alta-tope-general-de-espera-de-la-cabeza.md), cualquier escritura auditada puede contestar 503 `auditoria-ocupada`. El encabezado `Retry-After` lo pone hoy cada ruta, y solo algunas de bienes y de sucesos lo hacen. El manejador común de errores (`apps/api/src/app.ts:134`) lo tiene que poner para todas.

## Criterio de aceptación

- Un `ErrorDeDominio` que trae `reintentarEnSegundos` sale con `Retry-After` con ese valor, sea del módulo que sea y sin que la ruta haga nada (test por una ruta real de otro módulo, tráfico o acceso, con la cabeza de la auditoría tomada: 503 `auditoria-ocupada` con el encabezado).
- Si la ruta ya lo puso, queda uno solo, con el valor de la ruta (test con la constatación de bienes, que sigue igual).
- Un error sin ese dato, o con un valor que no es un entero mayor que cero, sale sin el encabezado. Un error que no es `ErrorDeDominio` tampoco lo lleva y sigue dando 500 (tests).
- La constatación del reclamo se prueba también con su espera por omisión, y no solo con una menor que el tope: hoy, con el tope de T1-640, sale sin el encabezado.
- El cuerpo de la respuesta y el log no cambian (test).
- Tests vistos en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; RFC 9110, `Retry-After`
- `modulos/bienes/src/aplicacion/constatacionDelReclamo.ts` (`AuditoriaOcupada`) y `modulos/bienes/src/http/fotos.ts:79` (`conReintento`): el antecedente

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final», tema 6 (Auditoría encadenada y anclas).
- Pedida por la sesión de revisión, 2026-12-30, al revisar T1-640. **Va antes de producción.** T1-640 no espera a esta: sin el encabezado, el 503 ya sale con su código.
- No toca los módulos. El encabezado que pone bienes queda redundante: sacarlo, si conviene, es otra tarea.
- Ajustada el 2026-12-30 por [T2-106](T2-106-plan-seguimientos-de-las-pr-625-637-639-y-640.md): suma la prueba con la espera por omisión. **Va enseguida después de T1-640.**

### Lo hecho (2026-12-31)

- `ponerReintento`, en `apps/api/src/app.ts`: el manejador de errores pone `Retry-After` si el error es un `ErrorDeDominio` con `reintentarEnSegundos` entero y mayor que cero, y la ruta no lo puso antes. El cuerpo y el log no cambian.
- **El OpenAPI también lo dice**, desde `apps/api/src/openapi.ts` y sin tocar módulos: toda ruta con permiso documenta la 503 `auditoria-ocupada` con su encabezado. Si la ruta ya declaraba una 503 por otra causa, conserva su texto y se le suma este. Las lecturas también, porque la consulta de la CNRT y la de una ruta reservada quedan auditadas antes de contestar.
- Los tests (`apps/api/src/reintento.test.ts`, 19) toman la cabeza de la auditoría de verdad, desde otra conexión, y atienden con `crm_app`: el alta de un operador de acceso, una consulta de la CNRT y la constatación del reclamo, con su espera por omisión y con una de 900 ms.
- Vistos en rojo antes: 5 de los 19. Los otros 14 cuidan lo que no tiene que cambiar. Los del valor y los del encabezado ya puesto se probaron rompiendo el código nuevo: sin mirar si la ruta ya lo puso, sin exigir un entero y sin exigir que sea mayor que cero falla al menos uno cada vez.

**Dos asserts existentes cambian**, en `apps/api/src/avisosDeOperacion.test.ts` («documenta las dos rutas, sus errores, los motivos y quién lee el cierre»), porque el OpenAPI ahora documenta la 503. Siguen comparando la lista exacta:

| Ruta | Exigía | Exige |
| --- | --- | --- |
| `GET /operacion/avisos` | 200, 400, 401, 403, 404, 422 | 200, 400, 401, 403, 404, 422, 503 |
| `POST /operacion/avisos/:id/cierre` | 204, 400, 401, 403, 404, 409, 422 | 204, 400, 401, 403, 404, 409, 422, 503 |

### Quién lo lee y quién ya lo ponía

- **Nadie cambia de comportamiento.** La cola del teléfono (`plataforma/ui/src/sinConexion/cola.ts`) mira solo el estado: un 5xx o un 429 detiene el envío y se reintenta con sus propios tiempos. Las pantallas miran el estado y el texto. `fetch` no reintenta solo por este encabezado, y no hay BFF. Si conviene que la cola lo respete, es otra tarea de `plataforma/ui`.
- **Los que ya lo ponían siguen igual, y sale uno solo:** los topes antes de leer el cuerpo (429: la constatación, las actas y los cuerpos grandes) y el máximo de exportaciones de sucesos (429, 30 s) usan errores sin `reintentarEnSegundos`. El tope de fotos y la auditoría ocupada de bienes sí lo traen, con el mismo valor que pone su ruta.
- **El modo degradado no lo lleva**, ni antes ni ahora: `stc-no-habilitado` y `linea-no-comprobada` no saben cuándo se resuelven.

### Lo que queda afuera

- La carga inicial de estaciones sigue sin el encabezado: `enSuLugar` arma un error nuevo y pierde `reintentarEnSegundos`. Está cargado en [T1-647](T1-647-red-ferroviaria-la-auditoria-ocupada-no-pierde-el-rastro-de-un-archivo.md).
- El texto público de la constatación (`esquemasDeLineaDeBase.ts`, de bienes) todavía dice 5 s de espera por omisión. Son 2. Es de [T1-648](T1-648-bienes-responder-y-auditar-bien-con-la-auditoria-ocupada.md).
- En el OpenAPI, el `Retry-After` de la 429 de los topes sale con el esquema anidado (`schema.schema`), porque `@fastify/swagger` lo arma distinto de como se lo escribió. Es anterior a esta tarea y no cambia ninguna respuesta. **Falta la tarea.**
- `apps/datos-de-prueba` tiene su propio manejador de errores, sin el encabezado: solo carga datos de prueba, no es la API.

### Verificación

Node 24, dos procesos: `apps/api` entero (507 tests, con MinIO) y los cinco archivos de tests de bienes y de sucesos que nombran `Retry-After` (72), en verde. También lint, los tipos de `apps/api`, límites y trazabilidad. La corrida completa de `pnpm verificar` queda para el CI.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** alta
- **Qué cambió:** Cuando la auditoría está ocupada, el sistema contesta que hay que reintentar. Ahora esa respuesta dice también en cuántos segundos, en cualquier módulo. Antes lo decían solo algunas operaciones de bienes. La descripción pública de la API lo dice en todas las operaciones que piden permiso.
- **Por qué es sensible:** Es la respuesta de toda operación que no se pudo guardar por no poder auditarse (REQ-PLA-003), y también la que puede recibir la CNRT en una consulta. No cambia qué se guarda ni qué se audita.
- **Qué mirar:** El dato es para otros sistemas que usen la API: ni la web ni el teléfono lo leen, y reintentan como antes. Los segundos son los mismos 2 que se esperó, no una medida de cuánto falta: si hay una carga larga en curso, el reintento puede volver a recibir el aviso. ¿Alcanza hasta que se acorten esas cargas (T1-647 y T1-648)? Además cambiaron dos comprobaciones de `avisosDeOperacion.test.ts`, que ahora esperan también este aviso en la lista exacta de respuestas documentadas.
- **Si está mal:** Se quita de un solo lugar (`ponerReintento`, en `apps/api/src/app.ts`) y la respuesta vuelve a salir sin los segundos, con el mismo código y el mismo texto. Ningún dato guardado depende de esto.
