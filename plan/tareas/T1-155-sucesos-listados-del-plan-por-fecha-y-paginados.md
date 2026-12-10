---
id: T1-155
titulo: Sucesos: simulacros, capacitaciones y versiones del plan ordenados por fecha descendente y paginados en la web
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-153, T1-154]
requisitos: []
requiere_humano: true
---

## Objetivo

Cerrar la parte de listados que encontró la revisión de la PR #165 (T1-40, pantallas del plan de respuesta): los simulacros, las capacitaciones y las versiones del plan se listan por id (`orderBy("s.id")` en `src/aplicacion/simulacros.ts`), así lo más reciente puede quedar en una página que nadie ve, y la web solo muestra la primera página sin avisar que hay más.

## Criterio de aceptación

API (`src/aplicacion/simulacros.ts`, `src/aplicacion/capacitaciones.ts`, `src/aplicacion/versiones.ts` y sus rutas y esquemas en `src/http/`):

- Cada listado se ordena por su fecha propia descendente (la del simulacro, la de la capacitación; para las versiones del plan, `vigente_desde`, porque `sucesos.versiones_del_pre` no tiene columna `fecha`: ver `db/migraciones/0004-plan-de-respuesta.sql`) y por `id` descendente para desempatar, con un cursor `(fecha, id)` opaco (`(vigente_desde, id)` en las versiones) en `despuesDe` y `siguiente` (en lugar del id solo). Un cursor mal formado da 422 con su código. OpenAPI y `SPEC.md` describen el orden y el cursor.
- Tests de integración: con dos páginas, la primera trae lo más reciente; dos registros con la misma fecha no se repiten ni se pierden entre páginas; un registro cargado después con fecha vieja aparece en su lugar por fecha.

Web (`src/web/PlanDeRespuesta.tsx`):

- Los tres listados piden página por página («Ver más») y muestran un aviso correcto: cuántos se ven, que hay más y, si falla la página siguiente, el error con «Reintentar» que conserva lo cargado (mismo criterio que T1-153 en el tablero). Al llegar la página, el foco va al primer elemento nuevo. Test.
- `pnpm verificar` y el e2e de sucesos pasan.

## Fuentes

- Revisión de la PR #165 (T1-40), 2026-12-01.
- REQ-SUC-019 (versiones del plan), REQ-SUC-021 (simulacros) y REQ-SUC-022 (capacitaciones); estándar de paginación de `delta4c-dev:api` (cursor estable).

## Notas

- Ajustada por T1-150 (2026-12-01, revisión de la PR #171): las versiones se ordenan por `vigente_desde` (la tabla no tiene `fecha`) y depende también de T1-153 (mismo criterio de «Ver más» y foco, mismo módulo).
- Creada por T1-150 (2026-12-01), segunda mitad del seguimiento de las pantallas de expediente y plan (la primera es T1-154, de la que depende para no pisarse en `src/web/sucesos.css` y en el mismo módulo).
- **Ajuste de la revisión de la PR #265 sobre 5d9c5c5 (2026-12-10), por delegación de Lorenzo:** pasa a `requiere_humano: true` porque depende de T1-153, que pasó a humana al depender de T1-142 (humana por el plazo del registro semestral). Instrucción 9 de T0-30 y ADR 0012 (consecuencias). No depende de esta ninguna otra tarea.
- **Ajuste de la revisión de la PR #265 sobre 0810d8b (2026-12-10), por delegación de Lorenzo:** sigue `requiere_humano: true`: depende de T1-153, que sigue humana porque T1-142, aun sin el plazo del registro semestral (que pasó a T1-275), cambia `expect` existentes de la recurrencia (ver la nota de T1-142). No depende de T1-275.
