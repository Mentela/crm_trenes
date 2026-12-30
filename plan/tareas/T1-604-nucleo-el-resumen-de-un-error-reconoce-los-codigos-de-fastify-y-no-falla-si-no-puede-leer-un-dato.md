---
id: T1-604
titulo: Núcleo: el resumen de un error reconoce los códigos de Fastify y no falla si no puede leer un dato
etapa: 1
modulo: plataforma/nucleo
estado: hecha
depende: [T1-592]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Dos detalles de `src/erroresEnRegistros.ts`, vistos al revisar las PR #605 y #610. Un código de Fastify (`FST_…`) no pasa por `codigoConocido`, así que un segundo envío queda en el log sin decir qué fue. Y un objeto con un getter que lanza hace fallar el resumen, en lugar de quedar como ilegible.

## Criterio de aceptación

- `codigoConocido` acepta los códigos `FST_` con la forma que usa Fastify, y nada más: un texto con un nombre de persona detrás de `FST_` no pasa. Con test.
- `datoSinErrores` y el recorrido del primer argumento, que usan `Object.entries`, no lanzan si falla un getter: ese dato queda `ilegible` y los demás se escriben. Con test de cada uno.
- Tests vistos en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; Ley 25.326, arts. 4 y 9.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Pedida por la sesión de revisión en la PR #610, 2026-12-29, como baja. No tiene fecha.

### Qué se hizo (2026-12-30)

- **Códigos de Fastify.** `codigoConocido` acepta los 94 de `fastify.errorCodes` (5.12.8), escritos en una lista, y ningún otro. No es una expresión: `FST_ERR_JUANA_PEREZ` tiene la misma forma que uno verdadero, así que ninguna forma cumple «un nombre detrás de `FST_` no pasa». `@fastify/swagger`, `@fastify/ajv-compiler` y `fastify-plugin` no traen códigos propios. `@fastify/error` usa además `FST_ERR` a secas, para una clase genérica que Fastify no lanza: no se incluye.
- **Al actualizar Fastify:** un test compara la lista con la versión que usa la API. Si una versión trae códigos nuevos, falla y hay que sumarlos.
- **Datos que no se pueden leer.** En `sinErroresEnteros`, cada clave y cada elemento de una lista se lee una sola vez; el que falla queda `ilegible` y los demás se escriben. En `err` queda `falla: { clase: "ilegible", pila: [] }`, con la forma de siempre.
- También se cubre un `Proxy` revocado o que no da sus claves, que hacía fallar igual la línea. Entre los datos del texto queda `ilegible`; como primer argumento, se escribe como un error (`falla`).
- **Qué cambia en lo que ya se escribía:** solo que un error de Fastify suma su código, en el log y en lo que guarda `codigoDelError` (auditoría y trabajos fallidos). Lo que se puede leer sale igual: 300.000 combinaciones al azar dieron el mismo resultado, también como JSON, con el código anterior y con éste (prueba temporal, no está en la PR).
- **Límite que sigue:** un getter que falla más adentro que una clave o una lista no se mira, como tampoco un error.

No se cambió ningún assert existente.

### Verificación

- **En rojo antes del cambio:** los 20 tests que piden algo nuevo. Los 10 que rechazan un texto que imita un código ya pasaban, porque antes no pasaba ninguno.
- En verde: `pnpm lint`, `pnpm typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest sobre `plataforma/nucleo`, `plataforma/eventos`, `apps/api` y `apps/worker`. `pnpm verificar` entero queda para el CI.
- El diff lo revisó el mismo agente que lo escribió. Falta una revisión independiente.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** cuando falla Fastify, la librería que atiende los pedidos de la API, el log dice ahora con qué código. Y si un dato no se puede leer, queda «ilegible» y el resto de la línea se escribe igual; antes fallaba la escritura de la línea.
- **Por qué es sensible:** es la regla que decide qué queda de un error en el log y en la auditoría. Si dejara pasar un texto cualquiera como código, podría quedar el nombre de una persona donde no corresponde (Ley 25.326, arts. 4 y 9).
- **Qué mirar:** en `erroresEnRegistros.ts`, ¿todos los textos de `CODIGOS_DE_FASTIFY` son códigos de la librería? Solo pasan los de esa lista, y un test comprueba que no falte ninguno.
- **Si está mal:** se corrige la lista en `plataforma/nucleo` y llega a la API y al worker. Lo que ya se escribió en un log con datos de una persona hay que borrarlo aparte; lo guardado en la auditoría no se puede borrar.
