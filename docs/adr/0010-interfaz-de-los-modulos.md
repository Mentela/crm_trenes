# 0010. Dónde viven las pantallas de los módulos y el design system que usan

Estado: Aceptada · Fecha: 2026-11-26 · Decide: Lorenzo (por delegación, la sesión principal; revisable con un ADR nuevo)

## Contexto

`docs/arquitectura.md` pone las pantallas de cada módulo en `modulos/<m>/src/web` (vertical slice). Pero todo lo que una pantalla necesita vive hoy en `apps/web`: los tokens y estilos, los componentes (`Boton`, `Tabla`, `Campo`, `RelojDePlazo`, `Panel`, estados), el cliente HTTP, la sesión y la guarda de escritura. Y `herramientas/limites.mjs` prohíbe, con razón, que alguien importe una app. La revisión adversarial de la planificación de la etapa 1 (PR #32) lo marcó como bloqueante: sin una decisión, las tareas de pantallas de sucesos, red, bienes y ambiente no se pueden escribir con «un solo módulo por tarea».

## Opciones consideradas

| Opción | A favor | En contra | Costo de operar |
| --- | --- | --- | --- |
| A. Paquete de plataforma `plataforma/ui` (`@crm/ui`) con el design system y las piezas de cliente que comparten las pantallas; los módulos exportan sus páginas y `apps/web` las monta | Respeta el vertical slice y los límites tal como están; las pantallas de módulos distintos se construyen en paralelo; una sola fuente del design system | Hay que extraer lo que hoy está en `apps/web` (dos tareas); un paquete más | Bajo |
| B. Todas las pantallas en `apps/web` | Nada que extraer | Contradice el vertical slice; todas las tareas de pantallas van en serie porque comparten módulo (`apps/web`), y la etapa 1 tiene más de 15 | Bajo, pero lento |
| C. Que `apps/web` exporte su design system y se permita importarlo | Sin extraer | Rompe «nadie importa una app»; arrastra el router y la sesión OIDC a los módulos | Bajo |

## Decisión

**Opción A.**

- `plataforma/ui`, paquete `@crm/ui`, sin esquema de base. Contiene:
  - estilo: `tokens.css`, `base.css` y las reglas de tokens con sus tests;
  - componentes base del design system «Informe de gestión»: botón, campo, tabla, panel, insignia, reloj de plazo, estados (cargando, vacío, error), esqueletos, toasts y los que sumen T0-32 a T0-35 cuando sean genéricos;
  - lógica pura de presentación (hora oficial, plazos, catálogo de módulos);
  - el cliente HTTP (`pedir`), que adjunta el token solo al mismo origen;
  - el contexto de sesión **de lectura** (usuario, roles, alcance; nunca el token) y la guarda de escritura (`<Escritura>`), sin el cliente OIDC ni la interpretación de los claims de Keycloak (eso queda en `apps/web`);
  - el alcance elegido (línea › ramal) como contexto de lectura. Es **solo un filtro de vista**: la API autoriza siempre con el token (`filtroDeAlcance` de `@crm/identidad`), nunca con lo que mande la pantalla;
  - más adelante, la cola de escritura sin conexión de la PWA (ADR 0005).
- Dos entradas: `@crm/ui` (lo que usan las pantallas: estilo, componentes, `pedir`, contextos de lectura) y `@crm/ui/sesion` (conectar la sesión del cliente, crear el cliente HTTP, el tipo con `token()`), que **solo importa `apps/web`**. Mientras `limites` no lo controle, lo controla la revisión.
- React, React DOM y TanStack Query van como `peerDependencies` en `@crm/ui` y en todo módulo con pantallas, con la misma versión que `apps/web`: los contextos solo funcionan con una sola instancia de React.
- `@crm/ui` y los módulos con `src/web` tienen un `tsconfig` con DOM, `jsx` y la declaración de los imports `*.css`, porque los paquetes se consumen desde el código fuente.
- `@crm/ui` entra en la cobertura por archivo del repo (80/80/80/75), como toda la plataforma.
- `apps/web` queda con el shell (barra lateral, cabecera, menú de comandos, cuenta), el router, el cliente OIDC con Keycloak y el **montaje**: `apps/web/src/modulos.ts` importa la entrada `web` de cada módulo y registra sus rutas.
- Un módulo exporta sus páginas desde `modulos/<m>/src/web/index.ts` como descriptores: ruta, tramo del breadcrumb, ancho (lectura o completo), permiso que pide y el componente (con carga diferida). El módulo importa `@crm/ui`; nunca `apps/web`.
- Pruebas: las pantallas de un módulo se prueban en el módulo con tests de componentes (jsdom, `// @vitest-environment jsdom`) que cubren estados, teclado y ARIA. El e2e del journey a 375 y 1280 px con axe lo lleva la tarea de `apps/web` que monta ese módulo, que se agenda apenas existe la primera pantalla del módulo para que las siguientes ya se vean montadas.
- Diseño: `apps/web/PRODUCT.md` y `apps/web/DESIGN.md` siguen siendo el contexto de `impeccable` para todas las pantallas, también las de los módulos.

## Consecuencias

- Positivas: las pantallas de módulos distintos se construyen en paralelo; una sola fuente del design system.
- Negativas o riesgos: dos tareas de extracción en la etapa 0 (crear `@crm/ui` copiando desde `apps/web`, y después pasar `apps/web` a usarlo y borrar las copias), que van después del marco tipo panel (T0-32 a T0-35) para no moverle el piso.
- Qué tiene que respetar el código: ningún módulo importa `apps/web`; `@crm/ui` no importa módulos ni apps ni conoce Keycloak; los colores y tamaños salen de los tokens de `@crm/ui`.
- Cuándo revisar: si `@crm/ui` empieza a juntar lógica de un módulo en particular.
