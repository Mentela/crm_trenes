---
id: T1-55
titulo: Ambiente: app de campo para capturar puntos y pasivos con fotos sin conexión
etapa: 1
modulo: modulos/ambiente
estado: hecha
depende: [T1-46, T1-57]
requisitos: []
requiere_humano: false
---

## Objetivo

Pantallas de campo para relevar la línea de base desde el teléfono: captura de puntos y pasivos con fotos, hora y posición del dispositivo, que funcionan sin conexión con la cola de escritura de `@crm/ui` (T1-57) y sincronizan al volver.

## Criterio de aceptación

- Usa los componentes, tokens y el cliente `pedir` de `@crm/ui` (nunca `apps/web`); se diseña y pule con la skill `impeccable` y `/delta4c-dev:ui`, con `apps/web/PRODUCT.md` y `apps/web/DESIGN.md` como contexto.
- Tests de componentes (`// @vitest-environment jsdom`) que cubren cargando, vacío, error y éxito, el recorrido con teclado y los roles y nombres ARIA; funciona a 375 y 1280 px.
- Exporta sus páginas como descriptores (`DescriptorDePagina`: ruta, tramo del breadcrumb, ancho, permiso y componente diferido) desde `src/web/index.ts`. Montarlas en `apps/web` y el e2e son otra tarea.
- Sin conexión, la captura queda en la cola y se ve como pendiente; al volver se envía una vez (idempotente) y un rechazo de la API se muestra junto al registro.
- La hora y la posición de captura salen del archivo o del dispositivo, nunca de la hora de envío.
- Solo ofrece puntos, pasivos y legajos dentro del alcance del usuario (lo filtra la API de T1-46).

## Fuentes

- [ADR 0005](../../docs/adr/0005-frontend-react-impeccable.md)
- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- [plan/requisitos/AMB.md](../requisitos/AMB.md)

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Plan (T1-55, modo autónomo): 1) `src/web/modelo.ts` puro (validación de los formularios de punto y pasivo, armado del descriptor de escritura con `sinConexion: true`, foto en base64 con el EXIF leído por `dominio/exif.ts` y la hora y posición del dispositivo tomadas al adjuntarla, filtro de las entradas de la cola de la línea de base) con su test; 2) `api.ts` (listados de puntos y pasivos sobre `pedir`, filtrados por la API) y `cola.ts` (una cola del módulo, creada a demanda); 3) pantallas `Campo.tsx` (portada: capturar, pendientes y rechazos de la cola, lo relevado en la vista) y `Captura.tsx` (punto y pasivo, con fotos), con tests jsdom de cargando, vacío, error, éxito, teclado, ARIA, sin conexión, envío al volver y rechazo; 4) descriptores en `src/web/index.ts`; 5) revisión y verificación.
- Hecho: `modulos/ambiente/src/web/` con tres páginas de escritura (la CNRT no las ve): `/campo` (portada: capturar punto o pasivo, `Pendientes` de la cola y lo relevado en la vista, que la API filtra por el alcance del token), `/campo/punto` y `/campo/pasivo` (`Captura.tsx`). Las altas se escriben con `enviarOEncolar` y `sinConexion: true` (puntos y pasivos no tienen datos reservados): sin señal, o si se corta, quedan en la cola como «Pendiente de envío»; `useEnvioAlVolver` monta `escucharReconexion` y la cola las manda una vez, con su `Idempotency-Key`; un 4xx queda «Rechazado» con el motivo junto al registro y se puede descartar. La hora y la posición de cada foto se fijan al adjuntarla (EXIF leído con `dominio/exif.ts` y la regla de `dominio/captura.ts`; si no, la hora del archivo en el teléfono o la del momento de adjuntarla, y la posición del GPS) y viajan en el cuerpo encolado: el envío diferido no las cambia. El formulario solo ofrece las líneas y los ramales del login. Lógica pura en `modelo.ts`, listados en `api.ts`, cola del módulo en `cola.ts`. devDependencies nuevas del módulo: `@testing-library/react`, `@testing-library/user-event`, `jsdom` y `fake-indexeddb` (mismas versiones que `@crm/bienes` y `@crm/ui`; cambia `pnpm-lock.yaml`).
- Tests: `modelo.test.ts` (21), `Captura.test.tsx` (17), `Campo.test.tsx` (8) e `index.test.ts` (3): cargando, vacío, error y éxito, teclado, roles y nombres ARIA, sin conexión, envío al volver una sola vez, rechazo visible y hora de captura. Nombran REQ-AMB-001 y REQ-AMB-002 (ya en `hecho`); la tarea no tiene requisitos propios.
- «Legajos»: la captura de puntos y pasivos no referencia legajos, así que la app no los lista; puntos y pasivos los filtra la API de T1-46.
- Pendiente fuera del módulo: (1) la web todavía no monta las páginas ni corre el e2e a 375 y 1280 px (T1-69); (2) mientras la web no cree una sola cola para toda la app, el módulo usa la suya (`colaDeCampo`, misma base de IndexedDB): T1-69 debería usar esa o pasarle la de la web, para que no haya dos instancias enviando a la vez; (3) la API todavía no deduplica por `Idempotency-Key` (tarea de `apps/api`/plataforma, ya anotada en T1-57); (4) las fotos se guardan en la cola sin reducir: con muchas fotos grandes la cola puede ocupar bastante almacenamiento del teléfono.
- Revisión: no había herramienta de subagentes en esta corrida; la hizo el mismo agente sobre el diff con los criterios de `revisor-codigo`, `revisor-seguridad` y `revisor-ui`. Corregido: las regiones `role="status"` vacías se ocultaban con `display: none` (no se anunciaban) y un archivo que no es JPEG ni PNG se previsualizaba como imagen; se sumó el test de que la web solo importa reglas puras de `dominio/`.
