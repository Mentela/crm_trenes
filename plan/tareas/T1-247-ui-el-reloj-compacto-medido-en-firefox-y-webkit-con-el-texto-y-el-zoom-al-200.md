---
id: T1-247
titulo: UI: el reloj compacto medido en Firefox y WebKit, con el texto y el zoom al 200 %, sin desbordes ni grupos partidos
etapa: 1
modulo: plataforma/ui
estado: bloqueada
depende: [T1-215]
requisitos: []
requiere_humano: true
---

## Objetivo

Pedido de la sesión de revisión del 2026-12-09 sobre la PR #245 (T1-215), decidido por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Corte de la cifra del reloj compacto con un span vacío»). T1-215 parte la cifra compacta entre grupos con un `<span class="reloj__corte">` vacío dentro de `<time>` (`plataforma/ui/src/componentes/RelojDePlazo.tsx`, líneas 62 a 71 en `origin/tarea/T1-215`, `e5c7cfe`) y un `<time>` flexible con `flex-wrap: wrap` y `column-gap: var(--cifra-separacion)` (`reloj.css`, líneas 159 a 168). Que cada tramo de texto sea un ítem anónimo de la caja flexible es lo que manda CSS Flexbox, pero T1-215 lo midió solo en Chromium (Notas de T1-215, «Medición en el navegador» y «Revisión»). Falta medirlo en Firefox y WebKit.

## Criterio de aceptación

- Medición con Playwright en Firefox y WebKit (y en Chromium, para comparar), con la misma página que midió T1-215 (`tokens.css`, `base.css` y `reloj.css`; cuatro relojes compactos en una lista de 560 px: por vencer «2 h 15 min», cumplido con atraso «23 h 59 min», vencido «1 d 4 h» y cumplido «15/12 04:00»), a 375 y 1280 px, en tema claro y oscuro, con el texto normal, el texto al 200 % y el zoom al 200 %. En cada caso: ninguna cifra ni leyenda desborda su columna ni pisa la cinta, ningún grupo queda partido (el número con su unidad; la fecha y la hora; cada tramo en un renglón), no hay scroll horizontal y axe (wcag2a, wcag2aa, wcag22aa) no da violaciones (WCAG 2.2, 1.4.4 y 1.4.10). La tabla de resultados va en Notas.
- **Sin tocar archivos de control.** Los proyectos de Playwright se configuran en `apps/web/playwright.config.ts`, que es archivo de control (`docs/automatizacion.md`, paso «Evaluar», línea 40: «configs»), y hoy son todos `browserName: "chromium"`; CI instala solo Chromium (`.github/`, también de control; `plan/decisiones.md`, fila del 2026-12-01 «El job e2e de CI falla de forma intermitente al instalar el navegador»). La medición no agrega proyectos ahí: va en un script dentro de `plataforma/ui` (por ejemplo, `plataforma/ui/medicion/reloj-compacto.mjs`, sin `.test.` en el nombre para que no lo tomen Vitest ni `pnpm verificar`) que lanza cada navegador con la API de Playwright (`firefox.launch()`, `webkit.launch()`) y se corre a mano después de instalar los navegadores (`pnpm --filter @crm/web exec playwright install firefox webkit`). Si el script necesita `@playwright/test` como dependencia de desarrollo de `@crm/ui`, se agrega en `plataforma/ui/package.json` con la versión exacta de `apps/web` (`1.63.0`); el `package.json` de la raíz no se toca. Eso cambia también `pnpm-lock.yaml`, que se sube en la misma PR (CI instala con `pnpm install --frozen-lockfile` y falla si el lock no coincide). Cómo correrlo va en el comentario de cabecera del script. Si ese camino no funciona sin tocar control, se dice en la PR y la medición queda anotada en Notas con el script en la PR.
- Si algún navegador desborda o parte un grupo, la corrección va en `plataforma/ui` (`reloj.css`, `RelojDePlazo.tsx`), con la skill `impeccable` y `/delta4c-dev:ui`, sin espacios duros (`plan/decisiones.md`, fila «Cifra del reloj compacto sin espacios duros») y sin cambiar asserts de `componentes.test.tsx` (líneas 248 y 266) ni de `reloj-compacto.test.tsx`; si no se puede sin tocarlos, la tarea se detiene y lo dice en la PR. Con la corrección se vuelve a medir en los tres navegadores.
- `pnpm verificar` y `pnpm --filter @crm/web e2e` pasan.

## Fuentes

- Revisión de la PR #245 (T1-215), sesión del 2026-12-09; Notas de T1-215 (`origin/tarea/T1-215`, `e5c7cfe`) y de T1-193.
- WCAG 2.2: 1.4.4 (cambio de tamaño del texto) y 1.4.10 (reflujo); CSS Flexible Box Layout, §4 (ítems anónimos de texto); estándar de UI de delta4c-dev.
- Verificado contra `origin/tarea/T1-215` (`e5c7cfe`): `plataforma/ui/src/componentes/RelojDePlazo.tsx` (líneas 62 a 71), `reloj.css` (líneas 159 a 168), `src/estilo/tokens.css` (`--cifra-separacion`) y `src/componentes/componentes.test.tsx` (líneas 248 y 266); contra `origin/desarrollo` (`a43ebf2`): `apps/web/playwright.config.ts`, `apps/web/package.json` (`@playwright/test` `1.63.0`), `plataforma/ui/package.json` (sin Playwright) y `docs/automatizacion.md` (línea 40).

## Notas

- Creada por T1-243 (2026-12-09). Ninguna tarea cubría Firefox ni WebKit: el reloj compacto en `/sistema-de-diseno` con e2e y axe es de T1-191 (`apps/web`, hecha), en Chromium.
- Humana: depende de T1-215 (humana, PR #245 sin integrar), y una automática no puede depender de una humana (ADR 0012, «Contexto», punto 1; T0-30, criterio 9). Si solo agrega la medición, por lo demás sería automática.
- Plan (T1-247, medición sin cambio de estilo): 1) test en jsdom de la página de medición (los cuatro relojes de T1-215 con sus cifras y estados, lista de 560 px, `tokens.css` + `base.css` + `reloj.css`, tema oscuro con `data-tema`, texto al 200 % con cada `--texto-*` en px duplicado); 2) la página con el componente real (`plataforma/ui/medicion/pagina.tsx`); 3) el script que la mide en los tres navegadores (`plataforma/ui/medicion/reloj-compacto.mjs`); 4) comprobar que el script detecta un desborde y un grupo partido rompiendo el CSS a propósito; 5) medir; 6) `pnpm verificar` y e2e; 7) revisión.
- Hecho: `medicion/pagina.tsx` arma el HTML con `renderToStaticMarkup` del `RelojDePlazo` real (no una copia del marcado) y los CSS del sistema en línea; `medicion/pagina.test.tsx` lo cubre (jsdom, 4 tests; rojo antes del archivo, verde después). `medicion/reloj-compacto.mjs` registra `tsx` con el tsconfig del paquete (JSX automático) y un cargador que deja vacío el `import "./reloj.css"`, lanza cada navegador con la API de Playwright, recorre 375 y 1280 px × claro y oscuro × texto normal, texto al 200 % y zoom al 200 % (viewport a la mitad a doble densidad; 375 px al 200 % quedan en 187 px, Playwright pide enteros) y mide con `Range.getClientRects`: scroll horizontal, contenido de la cifra más ancho que su celda, cada tramo de cifra y leyenda dentro de su columna y sin pisar la cinta, cada tramo de `<time>` («2 h», «15 min») en un solo renglón, y axe (wcag2a, wcag2aa, wcag22aa). Imprime la tabla en Markdown; sale con 1 si un caso falla y con 2 si un navegador no se pudo lanzar. Cómo correrlo va en su cabecera. `@playwright/test` `1.63.0` (la de `apps/web`) y `tsx` `4.23.15` (la de la raíz) pasan a dependencias de desarrollo de `@crm/ui`, con `pnpm-lock.yaml`; `tsconfig.json` del paquete incluye `medicion` para que `pnpm typecheck` revise la página y su test. La medición no agrega proyectos a `apps/web/playwright.config.ts` ni toca CI. No hizo falta corregir `reloj.css` ni `RelojDePlazo.tsx`: no se tocó ningún test existente.
- El script detecta lo que tiene que detectar (probado con CSS roto a propósito, sin commitear): con el `<time>` compacto en línea, a 1280 px con el texto al 200 % informa las cuatro cifras desbordadas (p. ej. «el contenido de la cifra desborda (160 > 105)»); con la cifra en `white-space: normal` y una columna de 50 px, informa «15 min», «23 h» y «59 min» partidos en dos renglones.
- Medición en Chromium (Playwright 1.63.0, Chromium 158.0.8127.36), 12 casos, la misma página que T1-215:

| Navegador | Ancho (px) | Tema | Modo | Renglones de cada cifra | Problemas | Violaciones de axe |
| --- | --- | --- | --- | --- | --- | --- |
| chromium 158.0.8127.36 | 375 | claro | texto normal | 1 · 1 · 1 · 1 | ninguno | 0 |
| chromium 158.0.8127.36 | 375 | claro | texto al 200 % | 1 · 1 · 1 · 1 | ninguno | 0 |
| chromium 158.0.8127.36 | 375 | claro | zoom al 200 % | 1 · 1 · 1 · 1 | ninguno | 0 |
| chromium 158.0.8127.36 | 375 | oscuro | texto normal | 1 · 1 · 1 · 1 | ninguno | 0 |
| chromium 158.0.8127.36 | 375 | oscuro | texto al 200 % | 1 · 1 · 1 · 1 | ninguno | 0 |
| chromium 158.0.8127.36 | 375 | oscuro | zoom al 200 % | 1 · 1 · 1 · 1 | ninguno | 0 |
| chromium 158.0.8127.36 | 1280 | claro | texto normal | 1 · 1 · 1 · 1 | ninguno | 0 |
| chromium 158.0.8127.36 | 1280 | claro | texto al 200 % | 2 · 2 · 2 · 2 | ninguno | 0 |
| chromium 158.0.8127.36 | 1280 | claro | zoom al 200 % | 1 · 1 · 1 · 1 | ninguno | 0 |
| chromium 158.0.8127.36 | 1280 | oscuro | texto normal | 1 · 1 · 1 · 1 | ninguno | 0 |
| chromium 158.0.8127.36 | 1280 | oscuro | texto al 200 % | 2 · 2 · 2 · 2 | ninguno | 0 |
| chromium 158.0.8127.36 | 1280 | oscuro | zoom al 200 % | 1 · 1 · 1 · 1 | ninguno | 0 |

  Coincide con T1-215: con el texto al 200 % a 1280 px cada cifra pasa a dos renglones («2 h» / «15 min»), sin desbordes ni grupos partidos.
- **Bloqueada: falta la medición en Firefox y WebKit.** En la sesión que la implementó (nube, 2026-12-10) no se pudieron instalar los navegadores: `pnpm --filter @crm/web exec playwright install firefox webkit` falla porque la red de la sesión no permite `cdn.playwright.dev` ni `playwright.download.prss.microsoft.com` (403 del proxy), y en `/opt/pw-browsers` solo está Chromium. El script lo informa y sale con 2: «firefox: no se pudo lanzar (browserType.launch: Executable doesn't exist at /opt/pw-browsers/firefox-1543/firefox/firefox)» y lo mismo para `webkit-2359`. Para cerrarla: en una máquina con esos navegadores, `pnpm --filter @crm/web exec playwright install firefox webkit` y `node plataforma/ui/medicion/reloj-compacto.mjs firefox webkit`; si sale 0, pegar la tabla acá y pasar a `hecha`; si algún caso falla, la corrección va en `reloj.css` / `RelojDePlazo.tsx` según el criterio 3. Otra salida es permitir esos dos hosts en el entorno de los agentes. El script y su página quedan en la PR, como pide el criterio 2 para cuando la medición no se puede completar.
- Verificación (máquina compartida con otros agentes, carga de 30 a 130): `pnpm verificar`: lint, tipos, límites (23 paquetes) y trazabilidad (277 requisitos, 90 hechos, 102 con test) en verde; Vitest 4406 de 4408, con dos fallas de tiempo ajenas a este cambio (`plataforma/db/src/plantilla.test.ts`, REQ-PLA-002, «1055 ms, menos de 1 s», y `modulos/red-ferroviaria/src/web/MapaSinDibujo.test.tsx`, REQ-RED-024) que pasan al correrlas solas (21 archivos, 216 tests, junto con todo `plataforma/ui`). `pnpm --filter @crm/web e2e`: 146 de 162 en la primera corrida; las fallas cambian de una corrida a otra (timeouts de 30 s) y la de `cuenta.spec.ts:162` («avisos flotantes») falla igual sin los cambios de esta tarea. La PR no toca nada que la web sirva: solo `plataforma/ui/medicion/`, dependencias de desarrollo, el `tsconfig` del paquete, documentación y la tarea. Conviene volver a correr los e2e con la máquina descargada antes de integrar.
- Revisión: no hay herramienta de subagentes en esta sesión; se hizo con los criterios de `revisor-codigo` y `revisor-ui` en el mismo contexto (alcance, tests existentes intactos, dependencias exactas que ya usa el monorepo, sin archivos de control). Sin problemas críticos ni altos.
