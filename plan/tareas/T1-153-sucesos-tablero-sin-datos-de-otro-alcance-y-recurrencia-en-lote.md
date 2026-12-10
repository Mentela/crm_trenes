---
id: T1-153
titulo: Sucesos: tablero sin datos de otro alcance, Ver más con reintento, foco al cargar y recurrencia en lote
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-38, T1-142, T1-156]
requisitos: []
requiere_humano: true
---

## Objetivo

Cerrar lo que encontró la revisión de la PR #163 (T1-38, pantalla del tablero de relojes). Al cambiar de línea o ramal, el tablero sigue mostrando la línea anterior como si fuera la elegida; «Ver más» falla en silencio; el foco no acompaña a lo que se carga; cada tarjeta pide su recurrencia aparte; y la región de estado aparece y desaparece, así que los lectores de pantalla no siempre la anuncian.

## Criterio de aceptación

Pantalla (`src/web/TableroDeSucesos.tsx`, `src/web/tablero.ts`, `src/web/sucesos.css`):

- **Cambio de alcance.** Con `placeholderData: keepPreviousData` el tablero muestra la página del alcance anterior mientras carga la nueva. Se elige una y se escribe en Notas: (a) mientras `isPlaceholderData` sea verdadero, la lista lleva `aria-busy="true"`, se atenúa y muestra la marca «Actualizando…» con el alcance nuevo, y ningún dato se rotula con la línea elegida hasta que llega; o (b) `keepPreviousData` se limita al cambio de escenario de peaje (la clave de la consulta compara el alcance: si cambia la línea o el ramal, se vacía y se ve el estado de carga). Test: al cambiar de Belgrano a San Martín, nunca hay un suceso de Belgrano bajo el título de San Martín sin la marca de actualización.
- **«Ver más» que falla.** Si falla la página siguiente (`isFetchNextPageError`), se muestra un aviso con el error y un botón «Reintentar» que vuelve a pedir esa página; lo ya cargado se conserva. Test.
- **Foco al cargar más.** Al llegar la página siguiente, el foco va al primer suceso nuevo (con `tabIndex={-1}` si hace falta), y no se queda en un botón que desaparece. Test.
- **Refresco periódico solo de la primera página.** El `refetchInterval` no vuelve a pedir todas las páginas cargadas: la consulta infinita no lleva `refetchInterval`, y una **consulta aparte** (`useQuery`, con su propia clave) pide solo la primera página cada intervalo y actualiza la cabecera y los relojes de esa página; lo demás queda hasta que el usuario lo pida. No se usan `refetchPage` ni `maxPages`: en TanStack Query v5 `refetchPage` ya no existe y `maxPages` limita cuántas páginas se guardan, no cuáles se refrescan. Test con un servidor de prueba que cuenta las llamadas: con tres páginas cargadas, cada intervalo pide una sola.
- **Región de estado siempre montada.** La región `role="status"` (hoy `sucesos-tablero__desactualizado`, que se monta solo cuando hay algo que decir) queda siempre en el DOM, vacía cuando no hay novedad, para que el anuncio llegue. Test.
- **Insignia y cinta coinciden.** Cada `RelojDePlazo` del tablero recibe el `avisoDesde` de la API (T1-156), así la insignia (`estadoDelReloj`) y la cinta dicen el mismo estado. Test con un reloj entre el inicio del aviso de la API y la fracción fija de `plataforma/ui`.

API (`src/aplicacion/tablero.ts`, `src/http/tablero.ts`, `src/http/esquemasDelTablero.ts`):

- **Recurrencia en lote.** `GET /sucesos/tablero` devuelve, por suceso de la página, un resumen de la recurrencia (`recurrente`, cantidad de antecedentes y `truncado`, con el criterio de T1-142), calculado para toda la página con un número fijo de consultas (no una por suceso), filtrado por el alcance del usuario con `condicionDe(usuario, "leer", "s", { ramal: true })` (`src/aplicacion/comun.ts`), como las demás consultas del módulo y `GET /sucesos/:id/recurrencia` (T1-142), y la web deja de pedir `GET /sucesos/:id/recurrencia` por tarjeta (`rutaDeRecurrencia` queda para el detalle). OpenAPI y `SPEC.md` actualizados. Test: el resultado de cada suceso coincide con el de `GET /sucesos/:id/recurrencia`, y la cantidad de consultas no crece con el tamaño de la página; un usuario restringido a una línea y un ramal no ve contados antecedentes de otra línea, otro ramal ni otra empresa (ni en la cantidad, ni en `recurrente`).
- `pnpm verificar` y el e2e de sucesos pasan.

## Fuentes

- Revisión de la PR #163 (T1-38), 2026-12-01.
- REQ-SUC-035; SO-PE-001 V.2.1 y V.3.3.7; WCAG 2.2: 2.4.3 (orden del foco), 4.1.3 (mensajes de estado); TanStack Query v5 (`isPlaceholderData`, `isFetchNextPageError`).

## Notas

- Ajustada por T1-150 (2026-12-01, revisión de la PR #171): la recurrencia en lote filtra por el alcance del usuario, con test; el refresco de la primera página va en una consulta aparte (sin `refetchPage` ni `maxPages`).
- Creada por T1-150 (2026-12-01). Depende de T1-142 (cambia el criterio y el límite de la recurrencia, en el mismo módulo) y de T1-156 (`avisoDesde` en `RelojDePlazo`).
- **Ajuste de la revisión de la PR #265 sobre 5d9c5c5 (2026-12-10), por delegación de Lorenzo:** pasa a `requiere_humano: true`. Depende de T1-142 por el criterio y el límite de la recurrencia, y T1-142 pasó a humana (su plazo del registro semestral en días hábiles cambia `expect` existentes). Por la instrucción 9 de T0-30 y el ADR 0012 (consecuencias), ninguna automática depende de una humana. Alternativa que no se tomó, para quien revise: separar de T1-142 el plazo del registro en una tarea humana aparte y dejar T1-142 (recurrencia, fila al corte y parte) y esta automáticas; la revisión pidió que T1-142 entera pase a humana.
- **Ajuste de la revisión de la PR #265 sobre 0810d8b (2026-12-10), por delegación de Lorenzo:** el plazo del registro semestral salió de T1-142 a T1-275 (humana: la primera mitad de la alternativa de la nota anterior) y la revisión pidió volver esta automática si T1-142, sin el plazo, ya no cambiaba `expect` existentes. Los sigue cambiando (la recurrencia por distancia real y el reemplazo de `kilometro` por `toleranciaKm`: `src/dominio/recurrencia.test.ts`, `src/http/indicadores.test.ts` y `src/web/tablero.test.ts`, ver la nota de T1-142), así que T1-142 sigue humana y esta también (instrucción 9 de T0-30). No depende de T1-275.
