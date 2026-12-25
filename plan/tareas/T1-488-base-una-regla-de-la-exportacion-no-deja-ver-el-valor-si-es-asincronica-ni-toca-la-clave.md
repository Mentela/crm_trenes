---
id: T1-488
titulo: Base: una regla de la exportación no deja ver el valor si es asincrónica ni toca la clave
etapa: 1
modulo: plataforma/db
estado: hecha
depende: [T1-479]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

[T1-479](T1-479-base-prioridad-alta-la-exportacion-puede-reservar-una-parte-de-una-columna.md) (PR #491) permite que una función decida qué sale en una columna. Quedan dos casos. Si la función es asincrónica y falla, la exportación da un error limpio, pero la promesa rechazada queda sin atender: Node escribe su mensaje, que puede citar el valor, y termina el proceso. Y con una regla sobre la clave primaria, las filas salen ordenadas por el valor original, y el orden da una pista.

## Criterio de aceptación

- Si una regla devuelve una promesa, la exportación falla como hoy y el rechazo de esa promesa queda atendido: no aparece en la consola ni termina el proceso. Con un test que la rechaza.
- Una regla sobre una columna de la clave primaria falla antes de escribir nada, con test.
- Sin reglas, el paquete sigue saliendo igual byte por byte. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; ADR 0015; REQ-PLA-011.

## Notas

- **Sensible:** datos personales. Prioridad baja: TypeScript impide una regla asincrónica salvo con un cast, y ninguno de los dos casos afecta a `eventos.outbox`.
- Pedida por la sesión de revisión en la PR #491, 2026-12-25.
- **Hecho (2026-12-25).** El plan fue: tests en rojo, código en `plataforma/db/src/exportacion.ts`, y sacar de a un control para ver fallar su test.
- **Si la regla devuelve una promesa,** la exportación falla con el mismo mensaje de antes (columna y número de fila, sin el valor), y antes de lanzarlo se atiende el rechazo. También si lo que devuelve es un objeto con `then` que no es una promesa: se llama a su `then`, y no importa si leerlo o llamarlo lanza, o si es asincrónico y falla.
- **Una regla sobre una columna de la clave primaria,** también de una compuesta, falla antes de crear la carpeta de destino. También con `incluirReservados`, como las demás reglas que no se pueden aplicar. Hoy nadie pasa una regla, así que no deja de andar nada; la clave de `eventos.outbox` es `seq`, no `datos`.
- **Sin cubrir:**
  - Una promesa que la regla empieza y no devuelve, o que lanza en lugar de devolver: si se rechaza, Node la sigue escribiendo.
  - Una tabla sin clave primaria: sus filas se ordenan por su texto original, también con una regla. Ya lo decía T1-479.
  - Una columna **reservada** que es parte de la clave primaria. La columna no sale, pero las filas siguen en el orden de su valor. Ya pasaba antes. Solo dejar afuera la tabla entera lo evita.
- **Tests:** 10 nuevos en `src/exportacionConReglas.test.ts`. 6 se vieron en rojo antes del código. De los otros 4, uno fija que las demás columnas sigan admitiendo una regla y tres (un `then` que lanza, que lanza al leerlo o que es asincrónico y falla) pasaban porque antes no se llamaba a `then`: se vieron en rojo sacando el control que les toca. Los de la promesa corren la exportación en un proceso hijo y comprueban que no escribe nada en la salida de errores, que el valor no aparece y que termina con código 0.
- **No cambió ningún assert de tests que ya existían.** El de la salida sin reglas, byte por byte, sigue igual y en verde.
- **Verificación local:** lint, tipos, límites y trazabilidad en verde. Vitest en verde en `plataforma/db` y `apps/worker/src/exportacion`: 259 tests. La corrida completa con cobertura queda para el CI.
- **Revisión:** la primera la hizo el mismo agente. Después la miraron dos revisores en contexto limpio: seguridad, sin hallazgos; código, que la nota no decía lo del orden con una columna reservada en la clave, y se corrigió.

## Para la revisión final

- **Tema:** 7. Exportación completa
- **Prioridad:** media
- **Qué cambió:** la función que decide qué sale en una columna ya no se puede usar sobre una columna de la clave primaria: la exportación falla antes de escribir nada. Y si esa función es asincrónica y falla, el error, que puede citar el valor, ya no aparece en la consola ni termina el proceso; la exportación falla igual que antes. Sin funciones, el paquete sale igual, byte por byte. No cambió ningún assert de tests que ya existían.
- **Por qué es sensible:** son datos personales que se podían ver en un log o deducir por el orden de las filas de la entrega final (Ley 25.326, arts. 4 y 10; técnico 9.2.6). Hoy ninguna exportación usa estas funciones.
- **Qué mirar:** ¿está bien que, si un dato reservado es parte de la clave primaria de una tabla, no se pueda tapar solo ese dato? Reservar la columna no alcanza para ocultar el orden: las filas siguen saliendo en el orden de su valor. Solo dejar afuera la tabla entera lo evita.
- **Si está mal:** el control se saca en `plataforma/db/src/exportacion.ts`, sin migración, y las filas vuelven a salir en el orden del valor original. En una tabla sin clave primaria, o con una columna reservada en la clave, el orden todavía puede dar esa pista. Y si una función empieza una promesa y no la devuelve, su error se sigue viendo en la consola.
