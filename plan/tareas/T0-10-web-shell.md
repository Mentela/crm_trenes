---
id: T0-10
titulo: Web: shell, design system Impeccable y e2e
etapa: 0
modulo: apps/web
estado: hecha
depende: [T0-01]
requisitos: []
requiere_humano: false
---

## Objetivo

App `apps/web` con React + Vite + TanStack Router y Query. Contexto de diseño con la skill `impeccable` (`apps/web/PRODUCT.md` y `apps/web/DESIGN.md`), partiendo de la identidad de la demo (previ, estilo «Informe de gestión», Geist, tema oscuro opcional). Tokens en `src/estilo/tokens.css`, layout con navegación por módulo, componentes base (botón, campo, tabla, estado vacío, error, cargando, reloj de plazo). Playwright configurado con smoke a 375 y 1280 px y axe.

## Criterio de aceptación

- `pnpm --filter @crm/web dev` levanta la shell
- Ningún componente usa colores o tamaños fuera de los tokens (lo verifica un test)
- Smoke e2e a 375 y 1280 px sin violaciones de axe
- Componentes base con sus estados (cargando, vacío, error) y foco visible
- Pasa `impeccable` en modo crítica sin hallazgos graves

## Fuentes

- docs/adr/0005
- C:/Users/loren/Proyectos/demo_trenes/web/PRODUCT.md, C:/Users/loren/Proyectos/demo_trenes/web/DESIGN.md, C:/Users/loren/Proyectos/demo_trenes/web/src/estilos.css y C:/Users/loren/Proyectos/demo_trenes/web/public/marca
- Skills `impeccable`, `/delta4c-dev:ui` y `/delta4c-dev:e2e`

## Notas

- **Plan (variante autónoma de `/delta4c-dev:feature`):** 1) paquete `@crm/web` (Vite 8, React 19, TanStack Router por código y Query, Lucide, Geist y Geist Mono autoalojadas con Fontsource); 2) tests primero: lógica de plazos y hora oficial, catálogo de módulos, regla de tokens y componentes base (jsdom), smoke e2e con axe; 3) tokens y componentes; 4) shell y páginas; 5) contexto de diseño, crítica, verificación.
- **Hecho:** `src/estilo/tokens.css` (único archivo con valores literales; tema oscuro con `data-tema="oscuro"`), `tokens.test.ts` con la regla léxica de `reglas.ts` (colores, largos con unidad, duraciones, estilos en línea y props de tamaño fuera de tokens; todo `var()` usado tiene que estar definido). Componentes base en `src/componentes/`: Boton (variantes, chico, cargando con `aria-busy`), Campo (ayuda y error ligados con `aria-describedby`, km en mono), Tabla (cargando, vacía, error con reintento, región desplazable), EstadoVacio, EstadoError, Cargando (esqueleto + `role="status"`), RelojDePlazo (norma al lado, estado en palabras, cinta por cuartos), Insignia y Panel. Shell con banda de previ, hora oficial UTC−3, conmutador de tema, navegación por área con los 18 módulos del plan (cajón `<dialog>` en el teléfono) y «Saltar al contenido». Rutas: `/` (panorama de etapas y estado de la API), `/modulos/$slug` (ficha y estado vacío; slug inexistente → 404 de la app) y `/sistema-de-diseno` (todos los componentes con sus estados). `PRODUCT.md` y `DESIGN.md` en `apps/web`.
- **Verificación:** `pnpm verificar` en verde con `DATABASE_URL=…/crm_t0_10` (46 tests de web dentro de 121); `pnpm --filter @crm/web e2e` 14/14 (7 tests × 375 y 1280 px) con axe WCAG 2.2 AA en tema claro y oscuro, sin scroll horizontal, foco visible y menú del teléfono con Escape.
- **Crítica `impeccable` (degradada: un solo contexto, la sesión no expone subagentes):** sin hallazgos P0 ni P1; Nielsen ≈ 29/40 (Bien). Detector `detect.mjs`: 0 hallazgos, en modo regex porque faltan sus parsers HTML. Pendientes P2/P3 para próximas tareas: la tabla de etapas se desplaza en el teléfono sin otra pista que el corte; cuando se habiliten módulos, la navegación tiene que distinguir habilitado de «etapa N»; no hay búsqueda ni atajos para 18 módulos; la región de la tabla y su panel comparten nombre accesible; el enlace «Sistema de diseño» del pie queda visible para todos.
- **Revisión (`/delta4c-dev:revision`) en un solo contexto** por la misma razón: un hallazgo corregido con test (la tabla pasaba a minúsculas todo el título en sus mensajes: «ramal f1»).
- **Decisiones menores:** dirección visual heredada de la demo (mundo establecido, sin tirada de conceptos ni entrevista: nadie responde en modo autónomo; lo inferido está marcado en `PRODUCT.md`). Navegación agrupada por área, no por etapa. Errores de campo junto al campo (la demo usaba solo una caja). Placeholders en `tenue` (4,5:1) y no en `sutil`. Playwright fijado en 1.63.0 para usar el Chromium que ya está en caché. El proxy de Vite reenvía `/api/*` a la API quitando el prefijo (la API monta `/salud` en la raíz): revisarlo con T0-11.
- **Fuera del alcance de `apps/web`, para una persona o una tarea:** `pnpm-lock.yaml` cambia (inevitable al sumar el paquete). Vite 8 se niega a levantar un segundo servidor de desarrollo del mismo proyecto: con `pnpm dev` corriendo en el mismo checkout, `pnpm --filter @crm/web e2e` falla al arrancar su servidor (puerto 5199); hay que pararlo antes. El script de tema en línea de `index.html` va a necesitar su hash cuando haya CSP. No se guardó el snapshot de la crítica (`.impeccable/` quedaría fuera de `apps/web`). Hay una versión nueva de la skill `impeccable` (v4.11.1); no se actualizó.
- **Instrucciones en los datos:** no se encontró texto en la tarea, las fuentes ni la demo que pidiera acciones fuera de la tarea.
