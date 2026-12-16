---
id: T1-327
titulo: Sucesos: el alta del aviso que no se pudo confirmar se verifica antes de reenviar, los «Ahora» se nombran por su campo, «Reintentar» tras un 409 no reenvía la misma versión y cada falla se anuncia una sola vez
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-105]
requisitos: [REQ-SUC-001]
requiere_humano: true
---

## Objetivo

Seguimiento de la PR #340 (T1-105, integrada en `desarrollo`, `3b998d9`). Sus Notas («Pasan a otras tareas», primera viñeta) dejan para esta tarea los criterios de T1-105 que no se pueden cumplir sin cambiar asserts de tests existentes de `modulos/sucesos/src/web/AvisoNuevo.test.tsx`. Cambiar un assert existente no lo decide un agente (regla de la casa: los tests no se aflojan): por eso es humana. Una persona aprueba cada cambio de assert, que la PR lista con el antes y el después.

## Criterio de aceptación

- **(1) Alta con 5xx o sin red: «No se pudo confirmar si se registró».** Cuando `registrarAviso` falla con 5xx o sin red (`AvisoNuevo.tsx:228-230`, hoy `No se registró. ${r.mensaje} Tus datos siguen acá.`), la pantalla no afirma que no se registró: dice que no se pudo confirmar si se registró, conserva los datos y ofrece verificar antes de reenviar. Un 401, un 403 y un 4xx con errores de campo siguen diciendo «No se registró», que ahí sí es un hecho (`:221-227`).
  - **Cómo se verifica el alta.** Hoy ningún endpoint de la API lee una clave de idempotencia (solo la cola sin conexión de la web manda `Idempotency-Key`, `plataforma/ui/src/sinConexion/cola.ts:158`) y no hay búsqueda del alta por quien la cargó. La tarea elige entre (a) una clave de idempotencia del alta (`POST /api/sucesos` con `Idempotency-Key`, guardada con el suceso, que devuelve el ya creado si se repite) y (b) una búsqueda del alta propia del usuario (por ejemplo, los sucesos que cargó en los últimos minutos con el mismo ramal, km y hora del suceso). La opción (a) es una decisión de arquitectura nueva para el repo (cómo y dónde se guarda la clave, cuánto vive, si vale para otras altas): se escribe un ADR `Propuesta` en `docs/adr/` y la tarea pasa a `bloqueada` en ese punto, con el resto de los criterios hechos o no. La (b) queda dentro del módulo (`aplicacion/`, `http/` y `src/web`) si no hace falta un ADR; la tarea dice en Notas por qué la eligió.
  - **Autorización y alcance de la verificación.** Sea cual sea la opción, verificar el alta autoriza por recurso como el resto del módulo: usuario autenticado, permiso de alta de sucesos, su empresa y su `filtroDeAlcance`; nunca devuelve ni revela un suceso fuera de ese alcance. Con (a), la clave de idempotencia queda atada al usuario y a la empresa: la misma clave enviada por otro usuario o desde otra empresa no devuelve el resultado ajeno (se trata como una clave nueva o se rechaza, sin revelar que existe).
  - Si al verificar el alta aparece registrada, la pantalla pasa al resultado (con el número del suceso) sin reenviar; si no aparece, reenvía una sola vez; si la verificación también falla, lo dice sin reenviar.
- **(2) Los dos «Ahora» se nombran por su campo.** Desde la #340 tienen nombres distintos, pero el primero se llama solo «Ahora» (`AvisoNuevo.tsx:418-420`) y el segundo «Ahora en la hora de conocimiento» (`:426-434`). El primero pasa a nombrar su campo (por ejemplo «Ahora en la fecha y hora del suceso»), con el texto visible «Ahora» al comienzo del nombre (WCAG 2.5.3).
- **(3) «Reintentar» tras un 409 no reenvía la misma versión.** Hoy, si la relectura devuelve la misma versión, se informa con esa versión (Notas de T1-105, «Reintento tras 409 con la misma versión»). Tras un 409, «Reintentar» relee y muestra el conflicto (qué cambió o que la API rechazó la versión) con «Ver el suceso», y no vuelve a pedir `/informar` con la versión que la API ya rechazó. Con 5xx o sin red sigue como está (verifica y, si sigue registrado, informa).
- **(4) Una sola vía de anuncio por falla.** El aviso del resultado que recibe el foco no tiene un `role="alert"` adentro: hoy la `section` enfocada (con `aria-label`) contiene el `role="alert"` de `EstadoError` (`plataforma/ui/src/componentes/EstadoError.tsx:20`). Y el mensaje del alta que falla (`AvisoNuevo.tsx:375-379`) no es a la vez `role="alert"` y destino del foco: o se anuncia por la región viva, o recibe el foco y se lee por él. La tarea elige cuál y lo dice en Notas. `EstadoError` es de `plataforma/ui`: si el arreglo pide cambiarlo, es otra tarea; dentro del módulo se puede dejar de usar `EstadoError` para el aviso enfocado.
- **Tests existentes que cambian** (`modulos/sucesos/src/web/AvisoNuevo.test.tsx`, en `desarrollo`), cada uno listado en la PR con el assert de antes y el de después; ningún título pierde su requisito:
  - `:335` «si el servidor no responde, lo dice y los datos siguen en el formulario» (texto exacto «No se registró. El servidor no respondió…»), por (1).
  - `:365` «si el alta falla (${caso}), el mensaje se anuncia y el foco va a él» (los casos 503 y sin red, por el texto; los cuatro, por `document.activeElement` igual al `role="alert"`), por (1) y (4).
  - `:150` «la hora de conocimiento arranca en la hora oficial y «Ahora» la pone en el suceso» (`getAllByRole("button", { name: "Ahora" })`) y `:412` «los dos «Ahora» tienen nombres accesibles distintos» (exactamente un botón llamado «Ahora»), por (2). `:162` (orden de Tab) lee el `textContent` y no cambia.
  - `:284` «si no pasa a informado, queda registrado, lo dice y deja reintentar» (409 y después informado con la relectura de la misma versión), por (3).
  - `:464` «tras un 409, «Reintentar» relee el suceso y, si cambió, muestra el conflicto…» (busca el `role="alert"` dentro del aviso enfocado) y `:622` «tras un reintento, el aviso enfocado tiene nombre accesible y hay un solo role=alert, que no es el destino del foco» (exige un `role="alert"`), por (4).
  - Los ayudantes `registrarEInformar` (`:455` y `:551`) y los tests que buscan el aviso con `findByRole("alert")` (`:299`; por los ayudantes, `:483`, `:505`, `:519` y `:558` a `:610`) cambian su **preparación** si (4) deja el aviso sin `role="alert"`, sin cambiar sus asserts.
  - Si (4) le quita `role="alert"` al mensaje del formulario (`AvisoNuevo.tsx:376`), también los que lo leen así: `:191`, `:206`, `:324` y `:341` (validación y 422). Si se elige que el mensaje siga como `role="alert"` y deje de recibir el foco, esos no cambian y sí `:365`.
- **Tests nuevos `REQ-SUC-001`:** el alta con 503 y sin red dice que no se pudo confirmar; la verificación que encuentra el alta no reenvía (un solo `POST`); la que no lo encuentra reenvía una vez; el primer «Ahora» con su nombre; tras un 409 con la misma versión en la relectura, un solo `/informar` y el conflicto a la vista; un solo anuncio por falla. Y de seguridad: la verificación de otro usuario, de otra empresa o fuera del `filtroDeAlcance` no encuentra el alta ajena; con (a), la misma clave de otro usuario u otra empresa no devuelve el suceso ajeno.
- `pnpm verificar` y el e2e de sucesos (`pnpm --filter @crm/web e2e`) en verde.

## Fuentes

- Notas de [T1-105](T1-105-sucesos-aviso-nuevo-accesible.md) (PR #340, «Pendiente o con choque con tests existentes», «Bloqueada» y «Pasan a otras tareas»), y sus criterios de aceptación.
- WCAG 2.2: 2.4.3, 2.4.6, 2.5.3 y 4.1.3; skill `delta4c-dev:ui`.
- Código leído en `origin/desarrollo` (`60d08e7`): `modulos/sucesos/src/web/AvisoNuevo.tsx` y `AvisoNuevo.test.tsx`; `plataforma/ui/src/componentes/EstadoError.tsx` y `src/sinConexion/cola.ts`. Sin `idempotency-key` en `apps/api`, `modulos/*/src` ni `plataforma/*/src` fuera de la cola de la web.

## Notas

- Creada el 2026-12-15 por [T1-329](T1-329-plan-seguimientos-de-las-pr-336-a-344.md), con el id que ya citan las Notas de T1-105.
- **Humana:** cambia asserts de tests existentes, y la opción (a) del alta pide un ADR. Ninguna automática depende de ella.
- [T1-332](T1-332-sucesos-el-aviso-nuevo-usa-el-pie-de-error-y-el-giro-de-carga-de-crm-ui.md) toca los mismos archivos (`AvisoNuevo.tsx` y `comun.tsx`): conviene tomarlas en serie.
