---
id: T1-155
titulo: Sucesos: simulacros, capacitaciones y versiones del plan ordenados por fecha descendente y paginados en la web
etapa: 1
modulo: modulos/sucesos
estado: hecha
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

**Plan y resultado (2026-12-23)**

- **API:** los tres listados van por su fecha (`fecha`; `vigente_desde` en las versiones) e `id` descendentes, con el cursor `(fecha, id)` en base64url (`cursorPorFecha`, `leerCursorPorFecha` y `despuesDelCursor` de `src/aplicacion/comun.ts`). El cursor mal formado da 422 `cursor-invalido`, como pide esta tarea; también el vacío y el `id` solo, que era el formato anterior. El tablero, el parte y las evidencias responden 400 con ese mismo código: no se tocaron. Uno de más de 200 caracteres lo corta antes el esquema, con 400. `cambios-significativos` y `personal` siguen por `id`: la tarea no los nombra.
- **Sin migración:** no se agregó un índice por `(fecha, id)`. Los simulacros ya tienen uno por empresa, línea y fecha, las capacitaciones uno por empresa y fecha, y las versiones de una línea son pocas (una revisión por año).
- **Web:** `src/web/Listado.tsx` (`useListado` y `ListadoPorPaginas`) pide página por página con «Ver más», dice cuántos se ven y si hay más, y sigue el criterio de T1-153. «Ver más» y «Reintentar» son el mismo `BotonOcupable`, así al fallar el foco no se mueve; al salir bien va a la primera fila nueva. Si falla la primera página, la pantalla de error queda en su lugar mientras se reintenta, y al recuperarse el foco va al listado. Cada intento, cada falla repetida y cada llegada se anuncian en una región de estado que está siempre. `AlSalirConFoco` pasó de `TableroDeSucesos.tsx` a `comun.tsx`, sin cambios para el tablero.
- **No lo pedía el criterio:** la tabla de versiones suma la columna «Rige desde», porque es la fecha por la que van ordenadas y no se veía; «Revisada» pasó al final para que «Comunicada» siga a la vista a 1280 px.
- **Límite conocido:** si entre una página y otra se corrige la fecha de un simulacro o de una capacitación ya cargados, la pantalla lo muestra una vez y en su lugar; si la corrección lo lleva de una página que falta pedir a una ya cargada, no aparece hasta que se vuelva a leer el listado.
- **Tests existentes:** no cambió ningún `expect` ni se quitó ningún test.
- **Fuera de alcance, para otras tareas:** (1) «Reintentar» de la situación del plan y de «Personal sin capacitación» usa todavía el botón que se deshabilita y pierde el foco: no son de los tres listados de esta tarea. (2) La API falsa de los e2e (`apps/web/e2e/api-sucesos-falsa.ts`) no tiene el plan de respuesta, y `apps/web` es de otra tarea: no hay un journey permanente. Se probó a 375 y 1280 px con un test temporal de Playwright, que no se subió (falla de la primera página y de la siguiente, dos reintentos, foco, axe y sin scroll horizontal). Ese test encontró que la tabla de capacitaciones ensanchaba la página en el teléfono; está corregido.
- **Revisión:** la sesión no tenía herramienta para lanzar subagentes: no hubo revisión independiente. La hizo el mismo agente sobre su diff con los criterios de `revisor-codigo`, `revisor-seguridad` y `revisor-ui`, y comprobó que los tests de foco, anuncios y cambio de empresa fallan al quitar el código que prueban.
- El nombre del archivo de esta tarea no coincide con el que recibió la sesión; se ubicó por el prefijo `T1-155-`.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados (es el más cercano: el listado de capacitaciones trae los legajos de los asistentes; el orden y las páginas no entran en ningún tema)
- **Prioridad:** media
- **Qué cambió:** los simulacros, las capacitaciones y las versiones del plan de respuesta se listan de lo más reciente a lo más viejo, y la pantalla deja pedir las páginas que siguen con «Ver más». Antes mostraba solo 50, elegidos por un identificador al azar, y lo más reciente podía no aparecer. Las versiones van por la fecha desde la que rigen, que ahora se ve en la tabla. No cambió ningún assert de tests existentes.
- **Por qué es sensible:** cada empresa ve solo lo suyo (contrato 7.2.10.2) y ahora se puede recorrer el listado entero, con los legajos que la API ya devolvía. El filtro por empresa, línea y ramal no cambió, y hay un test de que el cursor de una empresa no le abre registros a otra.
- **Qué mirar:** si las versiones del plan tienen que ir por la fecha desde la que rigen, como están, o por su número. Difieren cuando una versión con número más alto rige desde antes que otra.
- **Si está mal:** se cambia el orden en `listarVersiones` (`src/aplicacion/versiones.ts`). Son lecturas: no hay datos guardados que corregir.
