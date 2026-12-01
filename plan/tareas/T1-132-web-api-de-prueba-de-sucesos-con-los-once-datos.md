---
id: T1-132
titulo: Web: la API de prueba de sucesos aplica la misma regla de los once datos que el módulo
etapa: 1
modulo: apps/web
estado: hecha
depende: [T1-65, T1-173]
requisitos: []
requiere_humano: false
---

## Objetivo

`apps/web/e2e/api-sucesos-falsa.ts` dice que aplica la misma regla de los once datos que `modulos/sucesos/src/dominio/onceDatos.ts`, pero no es así. Lo marcó la revisión de la PR #140 (T1-65). Si la API de prueba acepta lo que la real rechaza, el e2e da verde aunque la pantalla esté mal.

## Criterio de aceptación

- La API de prueba usa la misma regla que el módulo. La opción preferida es importar `DATOS_MINIMOS` de `onceDatos.ts`, que no depende de Node, por un export público del módulo. Si no hay uno, se replica la regla con un test que compare las dos. La regla incluye:
  - fecha y hora ISO con zona y fecha válida;
  - km finito y no negativo;
  - conductor y jefe de tren como los recibe la API real;
  - «no aplica» rechazado para la fecha y hora y para el lugar (`admiteNoAplica`).
- El e2e de sucesos pasa.

## Fuentes

- Revisión de la PR #140 (T1-65), 2026-11-30. SO-PE-001 V.1.1.1; REQ-SUC-001.

## Notas

- Creada por T1-128 (2026-11-30). La corrección de la pantalla y de su aserción en el e2e es T1-131.
- Plan (2026-12-01, agente de T1-132): (1) test de integración que manda los mismos avisos a la API real y a la de prueba y compara las respuestas (rojo con la API de prueba vieja: 13 de 15 casos); (2) réplica pura de la regla en `apps/web/e2e/`; (3) la API de prueba la usa en el alta; (4) `pnpm verificar` y el e2e completo.
- Hecho: `modulos/sucesos` no publica `DATOS_MINIMOS` por ningún export (`contratos`, `http`, `web`, `worker`, `migraciones`), y agregarlo es tocar otro módulo; se eligió la segunda opción del criterio. La regla quedó replicada en `apps/web/e2e/once-datos-de-prueba.ts` (fecha y hora ISO con zona y fecha que existe, hora de conocimiento no anterior, ramal, km finito desde cero, conductor y jefe de tren con nombre o legajo como `personaONula`, «no aplica» rechazado para la fecha y hora y el lugar, sin fundamento o repetido; primero lo que impide el alta y después las marcas, como `validarSuceso`). `apps/web/e2e/api-sucesos-falsa.ts` la usa en el alta (los 422 llevan los mismos `errores` que la real) y ya no supone la hora de conocimiento. `apps/web/src/onceDatosDePrueba.test.ts` monta `@crm/sucesos/http` con identidad sobre una base efímera de PostgreSQL y compara estado, errores y datos faltantes con la API de prueba atendiendo por su `page.route`. Para eso `apps/web` suma en devDependencies `@crm/db`, `@crm/nucleo` y `fastify` (la misma versión que el resto). El patrón quedó anotado en `docs/arquitectura.md`.
- Hallazgo para `modulos/sucesos` (fuera del alcance de esta tarea, conviene abrir una tarea): la pantalla del aviso nuevo (`cuerpoDelAviso` de `modulos/sucesos/src/web/modelo.ts`) manda `conductor: null` y `jefeTren: null` cuando quedan vacíos, y el esquema de la API real (`persona` en `modulos/sucesos/src/http/esquemasDeSucesos.ts`, `type: "object"`) los rechaza con 400 (`/conductor must be object`). Lo mostró el test de comparación. Un aviso sin conductor (como el del primer journey del e2e) hoy no se puede registrar contra la API real. La API de prueba no replica ese 400 del esquema (el e2e dejaría de pasar por un error del módulo); el test de comparación manda el campo ausente y lo dice. El arreglo es aceptar `null` en `persona` o que la pantalla omita el campo, y entonces la API de prueba puede rechazar el `null` como la real.
- Verificación: `pnpm verificar` en verde (369 archivos, 3525 tests) y `pnpm --filter @crm/web e2e` en verde (146 tests, 375 y 1280 px). La revisión se hizo sin subagentes (la sesión no tiene herramienta para lanzarlos), con los criterios de `revisor-codigo` y `revisor-seguridad`.
- Revisión de la PR #185 (2026-12-01): la API de prueba aceptaba `conductor: null` y `jefeTren: null`, que es lo que manda la pantalla vacía y la real rechazaba con 400, así que el e2e daba verde con un flujo que en producción fallaba. Se hizo que la de prueba rechazara el `null` con 400 como la real y se abrió una tarea para `modulos/sucesos` (en esta rama se llamó T1-165; en `desarrollo` quedó como T1-173, porque T1-165 ya era otra tarea: se borró el archivo duplicado de esta rama).
- Fue bloqueada por T1-173: con la API de prueba fiel, el journey del aviso nuevo de `e2e/sucesos.spec.ts` (sin conductor ni jefe de tren) queda en rojo en 375 y 1280 px, porque la pantalla del módulo manda `null` y el alta responde 400. No se arregla en `apps/web` sin tocar otro módulo ni aflojar el test. Al integrarse T1-165: si el esquema acepta `null`, ajustar `erroresDeEsquema` y el caso del test de comparación a lo que responda la real; correr `pnpm verificar` y el e2e completo.
- Verificación (2026-12-01): `pnpm verificar` en verde (369 archivos, 3526 tests; en una corrida previa falló solo el test de tiempo de `plataforma/db/src/plantilla.test.ts` por carga, y pasa solo); `pnpm --filter @crm/web e2e`: 144 pasan y 2 fallan (el journey del aviso nuevo, por el 400 de arriba).
- Desbloqueada (2026-12-01): T1-173 se integró en `desarrollo` (PR #193). La API real acepta `conductor` y `jefeTren` como objeto, ausentes o `null` (`null` = ausente: no guarda persona y el dato queda faltante), descarta las propiedades extra (Fastify con `removeAdditional`) y por coerción `""`, `0` y `false` valen `null`. Se mergeó `desarrollo` en la rama y `aplicarEsquema` de `e2e/once-datos-de-prueba.ts` reemplaza a `erroresDeEsquema`: replica lo del esquema real que toca a los once datos, en su orden y con el mismo error de Ajv (el primero), y le pasa a la regla y al suceso guardado el aviso como lo deja el esquema. Persona: objeto (con `nombre` y `legajo` como texto o `null`, largo máximo, extras descartadas), ausente o `null`; `""`, `0`, `false` (o un arreglo de un elemento con uno de ellos) valen `null`; texto no vacío, otro número, `true` u otro arreglo es 400 (`must be object,null`). `noAplica`: arreglo de hasta once objetos con `dato` y `fundamento` obligatorios, `dato` dentro del enum de los once (un dato desconocido es 400 `must be equal to one of the allowed values`, no 422, como la real) y `fundamento` convertido a texto. La coerción se midió contra Fastify con el mismo esquema (por ejemplo, `[null]` o `[{…}]` en una persona son 400, y `fundamento: null` llega como `""`).
- El test de comparación (`src/onceDatosDePrueba.test.ts`) cambia el caso que afirmaba el 400 ante `null`: era el comportamiento que T1-173 descartó, no un aflojamiento; ahora afirma 201 con `conductor` faltante en las dos. Suma casos para propiedades extra, tipos no convertibles (400), coerción a `null` y a texto, y `noAplica` con un dato desconocido y el resto del esquema de la marca (20 tests, todos comparan estado, errores y datos faltantes con la real).

- Verificación (2026-12-01, tras T1-173): `pnpm verificar` en verde (380 archivos, 3665 tests) y `pnpm --filter @crm/web e2e` en verde (146 tests, 375 y 1280 px, incluido el journey del aviso nuevo de `e2e/sucesos.spec.ts` con conductor y jefe de tren vacíos).
