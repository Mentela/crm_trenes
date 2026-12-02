---
id: T1-215
titulo: UI: la cifra del reloj compacto parte entre grupos y la leyenda usa el interlineado del texto corrido
etapa: 1
modulo: plataforma/ui
estado: lista
depende: [T1-193]
requisitos: []
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #221 (T1-193, integrada en `23db43c`), sesión del 2026-12-02. El reloj compacto vive en `plataforma/ui` (`src/componentes/RelojDePlazo.tsx` y `reloj.css`; la cifra sale de `formatearDuracion`, `src/logica/plazo.ts`).

- **Cifra.** `.reloj__cifra` lleva `white-space: nowrap` y el compacto lo mantiene. Con el texto al 200 % a 1280 px, «2 h 15 min» (unos 160 px en mono) desborda la columna de `calc(var(--cifra-ancho) * 0.7)` (105 px) y da scroll horizontal (WCAG 2.2, 1.4.4 y 1.4.10; lo midió T1-193 y lo dejó en sus Notas).
- **Leyenda.** La `<small>` hereda `line-height: var(--interlinea-dato)` (1.1, `src/estilo/tokens.css`), que es para cifras de un renglón: partida en dos o tres renglones queda apretada. Y `overflow-wrap: anywhere` (T1-193) corta una palabra en cualquier letra.

## Criterio de aceptación

- La cifra compacta parte solo entre grupos («2 h» / «15 min»), nunca entre el número y su unidad, y no desborda su columna con el texto al 200 % a 1280 px: espacios duros (U+00A0) entre número y unidad con `white-space: normal` en la cifra compacta, o una columna que crece. Si se elige la columna que crece, la tarea muestra que las cintas de una lista siguen alineadas (el motivo por el que T1-193 la descartó). Lo que devuelve `formatearDuracion` no cambia para los tests existentes (`src/logica/plazo.test.ts` compara textos exactos): si hacen falta los espacios duros, se ponen al mostrar la cifra en `RelojDePlazo` o en una función nueva, y el lector de pantalla lee lo mismo.
- La leyenda compacta usa el interlineado del texto corrido (`--interlinea`, no `--interlinea-dato`) y `overflow-wrap: break-word` con `hyphens: auto` (la página declara `lang="es-AR"` en `apps/web/index.html`), en vez de `anywhere`.
- **Se autoriza cambiar** en `src/componentes/reloj-compacto.test.tsx` (en `23db43c`) el assert de la línea 52 (`overflowWrap` `anywhere` → `break-word`) y, si se elige partir la cifra, el test de las líneas 55 a 58 («la cifra del reloj compacto sigue en un renglón»), que pasa a exigir lo nuevo (la cifra parte entre grupos y no entre número y unidad), porque la regla cambia por la decisión de la revisión. El resto de ese archivo y de los tests del reloj no se toca ni se afloja.
- Tests del componente (`// @vitest-environment jsdom`) para el interlineado y el corte de la leyenda y para la cifra; verificación en el navegador a 375 y 1280 px, en los dos temas, con el texto al 200 % y con el zoom al 200 %, anotada en las Notas como en T1-193. axe sin violaciones.
- `pnpm verificar` y `pnpm --filter @crm/web e2e` pasan.

## Fuentes

- Revisión de la PR #221 (T1-193), sesión del 2026-12-02; notas de T1-193 (medición de la cifra a 1280 px con el texto al 200 %).
- WCAG 2.2: 1.4.4, 1.4.10 y 1.4.12; estándar de UI de delta4c-dev.
- Verificado contra `origin/desarrollo` (`91b15b7`): `plataforma/ui/src/componentes/reloj.css` (`.reloj__cifra`, `.reloj--compacto .reloj__cifra small`), `RelojDePlazo.tsx` (línea 62, `<time>` con `vista.figura`), `reloj-compacto.test.tsx` (líneas 47 a 58), `src/logica/plazo.ts` (`formatearDuracion`) y `plazo.test.ts`, `src/estilo/tokens.css` (`--interlinea`, `--interlinea-dato`); `apps/web/index.html`.

## Notas

- Creada por T1-209 (2026-12-02). Humana porque cambia asserts de un test existente (autorizado arriba por la sesión de revisión), y eso lo integra una persona. Ninguna automática depende de ella.
- El reloj compacto por vencer en `/sistema-de-diseno`, para que el e2e con axe lo mida, sigue en T1-191 (`apps/web`).
