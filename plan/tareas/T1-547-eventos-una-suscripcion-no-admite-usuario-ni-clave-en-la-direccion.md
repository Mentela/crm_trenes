---
id: T1-547
titulo: Eventos: una suscripción no admite usuario ni clave en la dirección
etapa: 1
modulo: plataforma/eventos
estado: hecha
depende: [T1-541]
requisitos: [REQ-PLA-004]
requiere_humano: true
---

## Objetivo

`crearSuscripcion` acepta una dirección con usuario y clave adentro (`https://usuario:clave@servidor/…`) y la guarda en claro. Un aviso ya va firmado con el secreto de la suscripción (HMAC, ADR 0003), así que esa clave no hace falta para saber quién lo manda.

## Criterio de aceptación

- Una dirección con usuario, con clave o con las dos se rechaza con `suscripcion-invalida` y un mensaje que dice qué sacar. Ni la respuesta ni el log repiten la dirección.
- Con las demás direcciones no cambia nada, tampoco con `permitirHttp`.
- Las suscripciones que ya están guardadas siguen despachando: no hay migración.
- Test de los tres casos y de que no se guarda nada. `pnpm verificar` en verde.

## Fuentes

- Técnico 9.2.1 inc. 4 y 9.2.3; Ley 25.326, art. 9; REQ-PLA-004.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Sin apuro: hoy ninguna ruta da de alta suscripciones.
- Si un sistema externo exige usuario y clave, se guardan aparte, como el secreto: eso sería otra tarea.
- Pedida por la sesión de revisión en la PR #560, 2026-12-28.

### Qué se hizo (2026-12-28)

- **`crearSuscripcion`** (`plataforma/eventos/src/suscripciones.ts`) rechaza la dirección con usuario, con clave o con las dos. Responde `suscripcion-invalida` (400), campo `url`: «Sacá de la URL el usuario y la clave (lo que está antes de la @): el aviso ya va firmado». Vale también con `permitirHttp`.
- **Decide sobre la dirección ya leída por `new URL`,** la misma que usa el envío, y no sobre el texto. Así alcanza a la clave sin usuario, al `%40` en el usuario, a la dirección con barras invertidas o sin barras y a la que trae espacios o saltos de línea.
- **La que no se puede leer** se rechaza como antes, con «La URL del webhook es https». El error de `new URL` repite la dirección entera en `input`: se descarta, no va como `cause` ni al log.
- Si además es `http` sin `permitirHttp`, salen los dos mensajes juntos.
- **No hay otro lugar que guarde o cambie la dirección.** `cambiarActividad`, que pausa y reactiva, solo escribe `activa`, y `crm_worker` no puede escribir en `suscripciones`. Una guardada con usuario y clave se puede reactivar y sigue despachando.
- `SPEC.md` del módulo suma una sección corta.

### Límites

- `https://@servidor` y `https://:@servidor` no llevan usuario ni clave: se aceptan, como antes.
- **Una clave con `/`, `?` o `#` sin codificar puede pasar.** En `https://usuario:12/ave@servidor`, la norma lee el servidor `usuario`, el puerto 12 y el camino `/ave@servidor`: no hay usuario ni clave, y se guarda. Si lo que sigue a los dos puntos no es un puerto, la dirección no se puede leer y se rechaza. No se puede distinguir de una `@` legítima en el camino.
- Un token en la consulta (`?token=…`) se sigue guardando en claro: el criterio no lo alcanza.
- **La dirección sale en la exportación completa,** también en la pedida sin los datos reservados: `apps/worker` deja afuera solo `suscripciones.secreto`. Con ella saldrían ese token y la clave de una suscripción vieja. Ya pasaba antes. Se propone una tarea en `apps/worker`, condición antes de dar de alta la primera suscripción externa.
- `cambiarActividad` devuelve la dirección, también la de una suscripción vieja con clave. Hoy ninguna ruta la usa.

### Tests y verificación

- 17 casos nuevos en `src/despachador.test.ts`. En rojo antes del código, los 11 de una dirección con credenciales que se puede leer. Los otros 6 ya pasaban y fijan lo que no cambia: las dos ilegibles, las tres con una `@` fuera del servidor y la suscripción guardada, puesta directo en la base.
- Cada rechazo comprueba la respuesta (`aProblema`), el error entero con lo no enumerable, lo escrito en la consola y que las filas de `eventos.suscripciones` son las mismas.
- Los tests del alta corren con el dueño de la base y no por ruta: no hay ninguna, y `crm_app` no tiene permisos sobre `suscripciones` (lo exige `permisos.test.ts`).
- **No cambió ningún assert ni test existente.** El de T1-541 con usuario y clave en la dirección (`fallasSinMensaje.test.ts`) ya la ponía directo en la base.
- En verde, con Node 24: `pnpm lint`, `pnpm limites`, `pnpm trazabilidad`, los tipos de `@crm/eventos`, `@crm/worker` y `@crm/api`, y Vitest sobre `plataforma/eventos` y `apps/worker` (40 archivos, 623 tests) y `apps/api` (28 archivos, 353 tests). `pnpm verificar` entero queda para el CI.
- **Revisión:** dos revisores independientes leyeron el código, sin hallazgos en él. Uno encontró que faltaba decir lo de la exportación completa.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** al dar de alta un sistema externo que recibe avisos, ya no se acepta una dirección con usuario o clave adentro (`https://usuario:clave@servidor`). El error dice qué sacar y no repite la dirección. No cambió ningún assert existente.
- **Por qué es sensible:** esa clave quedaba en claro en la base y en sus copias de respaldo (Ley 25.326, art. 9). No hace falta: cada aviso ya va firmado.
- **Qué mirar:** las direcciones que ya estuvieran guardadas con clave siguen igual y siguen recibiendo avisos; hoy no hay datos reales. Un token puesto en la consulta de la dirección (`?token=…`) se sigue aceptando y guardando en claro: ¿se acepta, o hay que guardarlo aparte? La dirección entera sale además en la exportación completa que se entrega al terminar la concesión, aunque se la pida sin los datos reservados: se propone una tarea para sacarle lo que pueda ser una clave.
- **Si está mal:** no se podría dar de alta un sistema externo que exige usuario y clave; los que ya están no se enteran. Revertir la PR vuelve al comportamiento anterior y no toca la base.
