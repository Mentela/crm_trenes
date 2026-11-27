---
id: T1-57
titulo: UI: cola de escritura sin conexión para la PWA
etapa: 1
modulo: plataforma/ui
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Agregar a `@crm/ui` la cola de escritura sin conexión que prevé el ADR 0005 y el ADR 0010, para que las pantallas de campo guarden lo capturado y lo envíen al volver la conexión.

## Criterio de aceptación

- Guarda los pedidos en IndexedDB con una clave de idempotencia y los reintenta en orden al volver la conexión; un rechazo definitivo queda visible y no bloquea al resto.
- Nunca guarda el token en la cola: se pide al enviar (test que inspecciona lo guardado).
- Cada entrada guarda el `sub` y la empresa de quien la capturó. Solo se envía si el usuario de la sesión es el mismo. Si no, queda retenida y solo la ve ese usuario. Al cerrar la sesión a propósito, la app pide confirmación antes de borrar los pendientes de ese usuario. Test: con la cola llena se cambia de usuario y no se envía nada ajeno. La cola es opt-in: solo encola los pedidos cuyo descriptor declara `sinConexion: true`, y ningún formulario con datos reservados lo declara (test: un pedido sin la marca no se encola).
- Tests con `fake-indexeddb` y cobertura por archivo del repo (80/80/80/75).

## Fuentes

- [ADR 0005](../../docs/adr/0005-frontend-react-impeccable.md)
- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): la cola queda atada al usuario que capturó (teléfono de campo compartido).
- Ajustada por la tercera revisión de la PR #40 (sesión principal): la cola no guarda datos reservados.
- Ajustada por la cuarta revisión de la PR #40 (sesión principal): la cola es opt-in por descriptor.
- Plan (T1-57, modo autónomo): 1) tests con `fake-indexeddb` por criterio (guardar con clave y orden, opt-in, sin token, atado a `sub` + empresa, rechazo visible sin bloquear, reintento en orden, cierre de sesión con confirmación); 2) `src/sinConexion/cola.ts` sobre IndexedDB; 3) `escritura.ts` (`enviarOEncolar`, `escucharReconexion`, `prepararCierreDeSesion`); 4) hook `useColaSinConexion`; 5) exportar desde `@crm/ui`, SPEC y `docs/arquitectura.md`.
- Hecho: `plataforma/ui/src/sinConexion/` con `crearColaSinConexion` (IndexedDB `crm-cola-sin-conexion`, almacén `pedidos` con orden autoincremental e índice único por clave; guarda ruta, método, cuerpo JSON, descripción, `sub`, empresa, estado, intentos y rechazo; nunca encabezados ni token), `enviarOEncolar`, `escucharReconexion` (al arrancar, en `online` y al cambiar la sesión), `prepararCierreDeSesion` y `useColaSinConexion` (solo lo del usuario de la sesión; al cambiar de usuario deja de mostrar lo del anterior en el mismo render). La cola solo escribe en rutas `/api/` de este sitio y manda `Idempotency-Key`; un 4xx queda `rechazado` con el `detail`/`title` del problem+json y no frena al resto; red caída, 5xx, 408, 425, 429 o 401 tras renovar detienen el envío sin alterar el orden. Dos envíos a la vez se serializan. `fake-indexeddb` 6.2.8 como devDependency de `@crm/ui`.
- Tests: `cola.test.ts`, `escritura.test.ts` y `useColaSinConexion.test.tsx` (39). La tarea no tiene requisitos en `plan/requisitos/`, así que los títulos no nombran ninguno. Cobertura de `src/sinConexion/`: 100 % líneas, 96 % ramas.
- Sin pantallas: el paquete da la lógica y el hook; la lista de pendientes y rechazos, el diálogo de confirmación del cierre de sesión y montar `escucharReconexion` son de `apps/web` (otra tarea: T1-68 o una nueva). No se tocó `apps/web`.
- Pendiente fuera del módulo: la API todavía no deduplica por `Idempotency-Key`; hasta que lo haga (tarea de `apps/api`/plataforma), un pedido cuya respuesta se perdió puede registrarse dos veces. Dos pestañas abiertas podrían enviar la misma entrada a la vez: también lo cubre esa deduplicación.
- Que ningún formulario con datos reservados declare `sinConexion: true` no lo puede forzar el paquete: lo documenta el SPEC y lo controla la revisión de cada módulo.
- Revisión: no había herramienta de subagentes en esta corrida; la hizo el mismo agente sobre el diff. Hallazgo corregido: el hook mostraba por un instante los pendientes del usuario anterior al cambiar de sesión.