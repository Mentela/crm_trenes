---
id: T0-35
titulo: Web: menú de cuenta, tema claro/oscuro/sistema, toasts y progreso de navegación
etapa: 0
modulo: apps/web
estado: hecha
depende: [T0-34]
requisitos: []
requiere_humano: false
---

## Objetivo

El pie de la barra lateral y el feedback del brief (`docs/diseno/layout-panel.md`): menú de cuenta con el usuario del login, tema de tres estados, avisos tipo toast y una barra fina de progreso al navegar.

## Criterio de aceptación

- Menú de cuenta al pie de la barra: avatar con iniciales, nombre, rol y empresa del usuario del login (T0-13); tema Claro / Oscuro / Sistema (Sistema sigue `prefers-color-scheme` y reacciona al cambio); Atajos; Cerrar sesión (e2e).
- El tema elegido se recuerda; el botón de tema de la banda vieja desaparece.
- Toasts abajo a la derecha: `aria-live="polite"`, se apilan, se cierran con botón o Esc; los de error no se van solos; API única para que cualquier pantalla los dispare (test).
- Barra fina de progreso arriba al navegar entre rutas que tardan; respeta `prefers-reduced-motion` (e2e).
- Esqueletos de carga como componente base, usados en Panorama (nada de spinner de página entera).
- axe sin violaciones a 375 y 1280; diseñado y pulido con `impeccable`.

## Fuentes

- `docs/diseno/layout-panel.md` §3 y §6.

## Notas

- **Plan (modo autónomo, la tarea es la spec):** 1) tema de tres estados como almacén compartido con test; 2) API única de avisos y su pila con test; 3) menú de cuenta (patrón menu de ARIA) con test de componente; 4) barra de progreso de navegación con test; 5) `Esqueleto` como pieza base, usado en `Cargando`, `Tabla` y el panorama; 6) quitar el conmutador de tema de la barra y de la banda; 7) e2e a 375 y 1280 con axe; 8) `DESIGN.md`, `PRODUCT.md` y `docs/arquitectura.md`.
- **Hecho:**
  - **Menú de cuenta** (`src/shell/MenuDeCuenta.tsx`, `cuenta.test.tsx`): reemplaza la cuenta y «Salir» del pie de la barra. Botón con avatar (iniciales), nombre y rol; abre hacia arriba (a la derecha con la barra colapsada) un menú con quién es (nombre, rol y empresa del token), el tema como control segmentado de `menuitemradio` (Claro / Oscuro / Sistema), «Atajos de teclado» (abre la hoja; el foco vuelve al botón al cerrarla) y «Cerrar sesión» (la lógica de salida de antes). Flechas, Inicio y Fin en círculo; Esc cierra y devuelve el foco, sin cerrar el panel del teléfono; Tab o un clic afuera cierran.
  - **Tema** (`src/shell/tema.ts`): preferencia `claro | oscuro | sistema` en `crm.tema`; Sistema sigue `prefers-color-scheme` y escucha su cambio (una sola `MediaQueryList`, el oyente se saca cuando nadie lo usa). `index.html` aplica también «sistema» antes del primer pintado. El comando de tema del menú de comandos sigue alternando Claro/Oscuro a partir del que rige (test de `marco.ts` sin cambios).
  - **El botón de tema desaparece** de la barra (era el de la banda vieja) y de la banda del acceso; `ConmutadorDeTema` y sus estilos se borraron. En el acceso rige el tema guardado.
  - **Avisos flotantes** (`src/avisos/avisos.ts` + `Avisos.tsx`): API única `avisar({ titulo, detalle, tono, duracion })` que devuelve el id, `cerrarAviso`, `limpiarAvisos`. La pila está en la raíz de las rutas (también sin sesión), abajo a la derecha, en una lista `aria-live="polite"` siempre presente; se apilan hasta 4 (sale el más viejo que no sea de error); botón «Cerrar aviso» y Esc (el más nuevo, o el que tiene el foco; no si hay un `<dialog>` o un menú abierto); los de error no se van solos, los demás a los 6 s con el tiempo detenido con el puntero encima o el foco adentro. Se limpian al terminar la sesión (`main.tsx`). Demo en `/sistema-de-diseno`.
  - **Barra de progreso** (`src/shell/BarraDeProgreso.tsx`): 2 px arriba mientras el router está `pending` más de 150 ms; avanza hasta el 90 % y al terminar se llena y se va; con `prefers-reduced-motion` queda quieta. Para que exista una ruta que tarda de verdad, `/sistema-de-diseno` se carga con `lazyRouteComponent` (su código baja al entrar).
  - **Esqueleto** (`src/componentes/Esqueleto.tsx`): renglón o insignia en cuatro anchos; `Cargando` y la fila de carga de `Tabla` lo usan, y el estado del servidor del panorama muestra esqueletos en lugar de la insignia «Consultando…».
  - Diseño con `impeccable` (mundo «Informe de gestión», sin tokens nuevos de color; tokens nuevos de medida: `--ancho-aviso`, `--caja-icono-aviso`, `--ancho-menu-cuenta`, `--alto-progreso`, `--dur-progreso`), capturas a 375 y 1280 en claro y oscuro revisadas, detector sin hallazgos.
- **Specs existentes ajustados al diseño nuevo** (sin aflojar ni bajar asserts): `acceso.spec.ts` cierra la sesión desde el menú de cuenta y suma que la banda no tiene botones; `shell.spec.ts` cambia el tema desde el menú (`aria-checked` en lugar de `aria-pressed`) y espera el título antes del primer Tab en `/sistema-de-diseno`, que ahora carga su código al entrar; `tactil.spec.ts` mide también el botón de cuenta, las opciones del menú y el cierre de un aviso (el panel del teléfono pasa de 24 a 28 controles con el menú abierto), y el test del acceso deja de nombrar el conmutador que ya no existe.
- **Decisiones chicas:** sin elección guardada rige Claro, no Sistema (DESIGN.md y PRODUCT.md: «claro por defecto, el oscuro no es el de siempre»). La empresa se muestra con su identificador del token en mono (`concesionaria`): no hay catálogo de nombres de empresa y no se inventan.
- **Para otras tareas:** `avisos.ts` y `Esqueleto` son de la web; cuando exista `@crm/ui` (T0-38/T0-39) conviene que pasen ahí para que las pantallas de `modulos/*/src/web` puedan avisar sin importar `apps/web` (ADR 0010). Un nombre legible de empresa necesita un catálogo de empresas (otro módulo). `<meta name="theme-color">` sigue fijo en azul noche (anotado en T0-32).
- **Revisión:** no había herramienta para lanzar los revisores en contexto limpio de `/delta4c-dev:revision` en esta corrida; se hizo una pasada propia sobre el diff (foco al cerrar menús y avisos, Esc entre diálogos, temporizadores, oyente de `matchMedia`, finales de línea). Conviene que la PR pase por los revisores.
- **Verificación:** `pnpm verificar` en verde (79 archivos, 716 tests) y `pnpm --filter @crm/web e2e` en verde (100 tests a 375 y 1280 px, con axe), con el puerto `PUERTO_E2E=5235` porque el 5199 lo usaba otro worktree.
