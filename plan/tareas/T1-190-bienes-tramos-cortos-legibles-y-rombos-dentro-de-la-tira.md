---
id: T1-190
titulo: Bienes: tramos cortos con marca legible a 375 px, rombos dentro de la tira y ubicación por km sin reusar otro km
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-102]
requisitos: []
requiere_humano: false
---

## Objetivo

Seguimientos de la revisión de la PR #202 (T1-102, integrada en `907d135`), uno medio y dos bajos:

- **Medio.** En la capa geográfica, un tramo se dibuja con `width: max(var(--largo), var(--esp-1))` (`modulos/bienes/src/web/bienes.css`, `.capa__tramo`), y `--esp-1` es 4 px (`plataforma/ui/src/estilo/tokens.css`). A 375 px un tramo corto queda en 4 px y la marca no cromática que distingue el estado (lisa, rayada cada `--esp-1-5`, punteada cada `--esp-2`, contorno) no se llega a ver: el estado queda dicho solo por el color (WCAG 2.2, 1.4.1 Uso del color; 1.4.11 Contraste no textual).
- **Bajo.** El rombo de un bien fuera de la concesión se ubica con `left: var(--desde)` y `translateX(-50%)` (`.capa__tramo.capa__marca--rombo`): en el primer y el último km de la tira, la mitad del rombo sale de ella.
- **Bajo.** En `src/aplicacion/capa.ts`, `ubicar` reusa la `UbicacionEnLaRed` completa de un tramo ya resuelto para otro km del mismo tramo (`tramoQueContiene(...)?.ubicacion`). Hoy se usan solo `dentro`, `tramo` y `situacion`, pero si se lee otro campo que depende del km (por ejemplo la progresiva o la distancia al extremo) saldría el del primer km preguntado.

## Criterio de aceptación

- Un tramo de cualquier largo muestra su marca no cromática a 375 y a 1280 px: ancho mínimo en el que la marca se lee, o un indicador por forma (por ejemplo un glifo o un patrón que no dependa del ancho). Tokens del sistema, claro y oscuro.
- Los rombos de los extremos quedan dentro de la tira (por ejemplo, acotando la posición entre medio rombo y el ancho menos medio rombo), sin cambiar el km que anuncian a un lector de pantalla.
- `ubicar` devuelve, para un km resuelto por un tramo ya conocido, solo `{ dentro, tramo, situacion }` (o el tipo que la tarea defina con esos campos), no la `UbicacionEnLaRed` de otro km; la consulta a RED sigue siendo una por tramo (T1-102).
- Tests del componente (`// @vitest-environment jsdom`) para el ancho o el indicador de un tramo corto y la posición de los rombos de los extremos; test de `capa.ts` que demuestre que dos km del mismo tramo no comparten campos propios del km. El e2e de bienes con axe a 375 y 1280 px en los dos temas pasa. Ningún test existente se afloja.

## Fuentes

- Revisión de la PR #202 (T1-102), seguimientos del 2026-12-01.
- WCAG 2.2: 1.4.1 y 1.4.11; estándar de UI de delta4c-dev; REQ-RED-005 (la situación es del tramo entero), citado en `capa.ts`.
- Código en `origin/desarrollo` (`f0c899d`): `modulos/bienes/src/web/bienes.css`, `src/aplicacion/capa.ts`, `plataforma/ui/src/estilo/tokens.css`.

## Notas

- Creada por T1-186 (2026-12-01). Automática: depende solo de T1-102 (hecha). Las tareas humanas de bienes pendientes (T1-167, T1-175) no tocan la capa.
- El e2e del rombo con un bien fuera de la concesión en la API de prueba es de `apps/web` (T1-191).
- Hecha (2026-12-10, agente autónomo). Plan seguido: (1) test del ubicador con el puerto de RED y refactor de `capa.ts`; (2) tests de componente que miden la tira en px y cambio de `bienes.css`; (3) `pnpm verificar` y e2e.
  - `src/aplicacion/capa.ts`: `ubicar` pasa a ser `crearUbicador(consultar)`, que guarda y devuelve solo `UbicacionDelTramo` (`{ dentro, tramo, situacion }`, con el tramo reducido a id y km). La consulta a RED sigue siendo una por tramo. Test: `src/aplicacion/capa.test.ts` (dos km del mismo tramo no comparten la progresiva ni la zona; extremos y fuera de la concesión se siguen preguntando).
  - `src/web/bienes.css`: un tramo no baja de `--esp-4` (dos pasos de la punteada, el patrón más largo) y su `left` se acota con `clamp(0%, --desde, 100% - ancho)` para no salir de la tira. El rombo se acota con `clamp(--medio-rombo, --desde, 100% - --medio-rombo)`, con `--medio-rombo: --esp-2` (media diagonal del rombo girado: ≈7 px). El nombre accesible de la tira no cambia (lo arma `descripcionDelRamal` con los km).
  - Tests de componente en `src/web/Capa.test.tsx` con `src/web/geometria.test-utils.ts`: jsdom no hace layout, así que el ayudante aplica `bienes.css` y los tokens de `@crm/ui` al elemento montado y evalúa `left` y `width` en px para una tira de 305 px (375) y de 890 px (1280), lo que mide en Chromium. En el navegador (Playwright, medición descartable) un tramo de 0,09 km en un ramal de 1000 km mide 16 px a los dos anchos y los rombos del km 0 y del último quedan a 1 px de los bordes, por dentro.
  - Queda: dos tramos cortos contiguos pueden superponerse al ensancharse (la tabla sigue siendo la alternativa exacta). El tic de un bien en el km 0 o en el último sobresale medio borde de la tira (`.capa__bien`); no lo pedía la tarea.
  - La revisión de `delta4c-dev:revision` se hizo en la misma sesión leyendo los roles de `agents/` (la sesión no tenía herramienta de subagentes).
  - Verificación: `pnpm verificar` en verde (430 archivos, 4379 tests; límites y trazabilidad ok). e2e de bienes: 8/8 a 375 y 1280 (axe y sin scroll horizontal) con `--timeout=120000`, porque la máquina compartida estaba con carga 30–80 en 4 núcleos y el journey pasaba los 30 s también sin este cambio (probado con el `bienes.css` de `desarrollo`). e2e completo: 159 de 162; las 3 que fallaron son de `acceso.spec.ts` y `cuenta.spec.ts` (avisos flotantes, con tiempos), no tocan bienes, y al reintentarlas pasaron 3 de 4 corridas.
