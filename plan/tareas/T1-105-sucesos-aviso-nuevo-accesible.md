---
id: T1-105
titulo: Sucesos: pantalla del aviso nuevo accesible (foco no tapado, foco que no se pierde, errores ligados) y reintento seguro
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-26]
requisitos: []
requiere_humano: false
---

## Objetivo

Corregir lo que la revisión de la PR #120 (T1-26) encontró y que se integró sin corregir. La pantalla del aviso nuevo tiene que cumplir WCAG 2.2 AA, como pide el estándar de UI del repo.

## Criterio de aceptación

- **(alto, confirmado)** Debajo de 960 px, la barra de acciones `position: sticky` de `.sucesos-aviso__acciones` (`src/web/sucesos.css`) no tapa el campo que tiene el foco (WCAG 2.4.11). Por ejemplo, con `scroll-padding-bottom` igual al alto de la barra, o sin sticky en pantallas angostas. Test e2e o de componente que enfoca el último campo en 390 px y comprueba que queda visible.
- Cuando el alta falla con 401, 403, 5xx o sin red, el mensaje se anuncia (`role="alert"` o región `aria-live`) y el foco va al mensaje.
- Después de «Cargar otro aviso» y de un «Reintentar» que pasa a informado, el foco queda en un elemento que existe (el título o el primer campo), no en el `body` (WCAG 2.4.3).
- En las preguntas de sí o no (datos 6 y 10), el error está ligado al grupo (`aria-describedby` en el `fieldset` o en los radios), y el foco de la validación lo anuncia.
- Los dos botones «Ahora» tienen nombres accesibles distintos.
- «Reintentar» no reenvía la misma versión del alta después de un 409 o un 422: muestra el conflicto o el error de validación. Con 5xx o sin red, la pantalla no dice «No se registró» como un hecho: dice que no se pudo confirmar y ofrece verificar antes de reenviar.
- Los controles nuevos reusan el pie de error de `Campo` de `@crm/ui` (con su ícono) en vez de repetirlo.
- `pnpm verificar` y el e2e de la pantalla en verde.

## Fuentes

- Revisión de la PR #120 (revisor-ui y revisor-codigo), hallazgo alto validado en `sucesos.css:44-56`.
- Skill `delta4c-dev:ui` (WCAG 2.2 AA).

## Notas

- Creada por T1-104 (2026-11-30). La PR #120 se integró a mano antes de que corriera su corrección.
- Plan (T1-105, 2026-12-15), solo `modulos/sucesos/src/web`: (1) tests de componente por criterio con REQ-SUC-001 en el
  título; (2) sin sticky en la barra de acciones; (3) foco al mensaje del alta que falla sin faltas de campo, al primer
  campo tras «Cargar otro aviso» y al título o al aviso tras cada reintento; (4) `aria-describedby` y `aria-invalid` en
  los radios de sí o no; (5) nombre propio para el segundo «Ahora»; (6) «Reintentar» que relee antes de informar;
  (7) ícono en el pie de error de los controles propios.
- Hecho:
  - `sucesos.css`: `.sucesos-aviso__acciones` ya no es `position: sticky` en ningún ancho (se eligió «sin sticky»
    sobre `scroll-padding-bottom`, porque el alto de la barra cambia cuando los botones se apilan a 375 px). Lo
    controla `estilos.test.ts` (leyendo la hoja, como `red-ferroviaria/src/web/estilos.test.ts`).
  - `AvisoNuevo.tsx`: el alta que falla con 401, 403, 5xx o sin red enfoca el mensaje (`role="alert"`, `tabIndex=-1`);
    un 4xx con errores de campo sigue llevando al primer campo. «Cargar otro aviso» enfoca «Línea». En el resultado,
    el foco va al título al llegar y, después de cada reintento, al título si pasó a informado o al aviso que quedó.
  - Reintento seguro (`modelo.ts`: `fallaAlInformar` y `despuesDeReleer`; `api.ts`: `releerSuceso`): «Reintentar»
    primero relee `GET /api/sucesos/:id`. Si ya está informado, no reenvía; si cambió (otra versión u otro estado),
    muestra el conflicto con «Ver el suceso» y sin reintentar; solo si sigue igual, informa con la versión releída. Un
    422 muestra el error de validación sin «Reintentar»; un 401/403, el rechazo sin «Reintentar». Con 5xx o sin red
    dice «No se pudo confirmar si pasó a informado» y ofrece verificar antes de reenviar.
  - `comun.tsx`: los radios de `CampoSiNo` llevan el `aria-describedby` y `aria-invalid` del grupo; el pie de error de
    los controles propios lleva el ícono de `Campo` (`CircleAlert`, dibujado en línea y `aria-hidden`).
  - El segundo «Ahora» se llama «Ahora en la hora de conocimiento».
- Pendiente o con choque con tests existentes (no se cambiaron títulos ni asserts):
  - **Alta con 5xx o sin red:** el criterio pide no decir «No se registró» como un hecho, pero el test existente
    «REQ-SUC-001: si el servidor no responde, lo dice y los datos siguen en el formulario» exige el texto exacto
    «No se registró. El servidor no respondió. Probá de nuevo en un momento. Tus datos siguen acá.». Se dejó ese
    texto; sí se llevó el foco al mensaje. Para cumplirlo hace falta cambiar ese assert (decisión humana) y, para
    «verificar antes de reenviar» el alta, una clave de idempotencia o una búsqueda del alta en la API (fuera del
    alcance de `src/web`).
  - **Nombres de los «Ahora»:** el test existente busca un botón llamado exactamente «Ahora» (y el del orden de
    tabulación, su texto «Ahora»), así que el primero conserva ese nombre y el segundo se distingue.
  - **Pie de error compartido:** @crm/ui no exporta el pie de `Campo`; sus controles se replican en `comun.tsx` con el
    mismo marcado e ícono. Exportarlo desde `plataforma/ui` es otra tarea (otro paquete).
  - **Reintento tras 409 con la misma versión:** el test existente del 409 espera que «Reintentar» termine en
    informado con una relectura que devuelve la misma versión; por eso, si la relectura dice que nada cambió, se
    informa con esa versión (ya verificada, no a ciegas).
  - El e2e de foco a 390 px no se agregó a `apps/web/e2e` (otro paquete): lo cubren el test de la hoja y una prueba
    manual con Playwright descrita en la PR.
- **Bloqueada (2026-12-15), por la revisión de la PR #340.** No se cumplen tres criterios de aceptación, y ninguno se
  puede cerrar dentro de `modulos/sucesos` sin una decisión humana:
  1. **Alta con 5xx o sin red (decisión humana).** Cumplir «no decir “No se registró” como un hecho» obliga a cambiar
     el assert del test existente «REQ-SUC-001: si el servidor no responde, lo dice y los datos siguen en el
     formulario», que exige ese texto exacto. Cambiar un assert existente no lo decide un agente. Además, «verificar
     antes de reenviar» el alta necesita una clave de idempotencia o una búsqueda del alta en la API, que puede pedir
     un ADR. Hace falta que una persona diga si se cambia ese assert y cómo se verifica el alta.
  2. **Pie de error compartido (otro paquete).** Tarea nueva propuesta, módulo `plataforma/ui`: «UI: exportar el pie
     de error de `Campo` (con su ícono) para controles propios». Después, en `modulos/sucesos`, reemplazar
     `IconoDeError` y `PieDeCampo` de `comun.tsx` por el export.
  3. **E2e a 390 px (otro paquete).** Tarea nueva propuesta, módulo `apps/web`: «Web: e2e del aviso nuevo a 390 px,
     el último campo enfocado queda visible y el foco no cae en el `body`». Hoy solo lo cubre `estilos.test.ts`, que
     comprueba por texto que la hoja no tenga `position: sticky`.
  Las dos tareas nuevas no se crean desde esta PR porque quedan fuera de su alcance (`plan/tareas/` de otras tareas);
  las abre quien planifica. Esta nota quedó reemplazada por la de «Hecha» que sigue: la tarea no vuelve a `lista`, y
  lo pendiente pasa a las tareas que se listan en «Pasan a otras tareas».
- **Hecha (2026-12-15), tras la segunda revisión de la PR #340.** Se corrigió, con un test por arreglo:
  - «Reintentar» ya no usa el `cargando` de `Boton` (que lo deshabilita y tira el foco al `body`): es un `button` con
    las clases de `Boton`, `aria-disabled` y `aria-busy` mientras verifica, que ignora los clics. Una región viva
    (`role="status"`) dice «Reintentando…» (WCAG 2.4.3 y 4.1.3).
  - Se agregó el espacio entre el mensaje del 409 y «Reintentar».
  - Mientras verifica, «Reintentar» muestra el mismo giro de carga que `Boton cargando` (el trazo de `LoaderCircle`
    con `boton__giro`, quieto con `prefers-reduced-motion`) y se ve atenuado y sin hover por `aria-disabled`.
  - `releerSuceso` pasa su propio `prohibido`: un 403 al releer dice «No se pudo leer el suceso registrado: tu rol no
    permite verlo.», no que el rol no permite registrar sucesos.
  - El aviso del resultado que recibe el foco es una `section` con `aria-label` (el título de la falla), sin otro
    `role="alert"` encima del de `EstadoError`.
- **Pasan a otras tareas** (no se cambió ningún título ni assert de test existente):
  - **T1-327 (sucesos, humana):** los criterios que chocan con asserts existentes: el alta con 5xx o sin red que diga
    «No se pudo confirmar» y verifique antes de reenviar (el test exige «No se registró. El servidor no respondió…»);
    los dos «Ahora» con nombres distintos (el test exige un botón llamado exactamente «Ahora»); y «Reintentar» tras
    un 409 que no reenvíe la misma versión (el test del 409 espera que termine en informado si la relectura devuelve
    la misma versión). También el doble anuncio del mensaje del alta que falla: el test «si el alta falla (…), el
    mensaje se anuncia y el foco va a él» exige que el elemento enfocado sea el mismo `role="alert"`, y en el
    resultado el test del 409 exige un `role="alert"` dentro del aviso enfocado; dejar una sola vía obliga a cambiar
    esos asserts.
  - **apps/web:** el e2e del aviso nuevo a 390 px (el último campo enfocado queda visible y el foco no cae en el
    `body`), en una tarea propia.
  - **plataforma/ui:** exportar el pie de error de `Campo` (con su ícono) para reusarlo en los controles propios, en
    una tarea propia; después se reemplazan `IconoDeError` y `PieDeCampo` de `comun.tsx`.
