---
id: T1-159
titulo: Sucesos: navegación entre aviso nuevo, detalle, expediente y tablero, y el export de páginas al día
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-66, T1-37, T1-38, T1-39, T1-40]
requisitos: []
requiere_humano: false
---

## Objetivo

Que se pueda recorrer el módulo de sucesos con enlaces, sin escribir direcciones: la revisión de la PR #177 (T1-66) encontró que el journey e2e llega al expediente y al parte diario con `page.goto` porque no hay enlace que lleve ahí.

## Criterio de aceptación

- **Aviso nuevo → detalle.** Cuando el aviso queda registrado («Suceso registrado» / «Suceso registrado e informado», `src/web/AvisoNuevo.tsx`), la confirmación enlaza al detalle del suceso creado (`/modulos/sucesos/<id>`, con `RAIZ_DEL_MODULO` como en `TableroDeSucesos.tsx`), también cuando quedó registrado sin informar o fuera de la concesión. Test.
- **Detalle → expediente.** El detalle (`src/web/DetalleDelSuceso.tsx`) enlaza al expediente del suceso (`/modulos/sucesos/<id>/expediente`); el expediente ya vuelve al suceso («Volver al suceso», `ExpedienteDelSuceso.tsx`). Test.
- **Tablero → parte, registro y plan.** La portada del módulo (`src/web/TableroDeSucesos.tsx`, ruta `/`) enlaza al parte diario, al registro semestral y al plan de respuesta (`/parte-diario`, `/registro-semestral`, `/plan-de-respuesta`), con el texto de su miga. La CNRT, que solo lee, los ve igual (las tres son de lectura, técnico 10.2). Test.
- Los enlaces son `<a href>` reales (se abren en otra pestaña y se leen como enlaces), con texto que dice a dónde llevan (WCAG 2.4.4) y el estilo de enlace del módulo; skill `impeccable` + `delta4c-dev:ui`.
- **Export `paginas`.** En `src/web/index.ts`, `paginas` (solo el aviso nuevo, T1-65) ya no lo importa nadie fuera del módulo desde que `apps/web` monta `paginasDelModulo` (T1-66, `apps/web/src/modulos.ts`), y el comentario de cabecera todavía dice que la web monta `paginas`. Se quita el export (o, si algo lo usa, se deja con un comentario cierto) y el comentario pasa a decir lo que hace hoy: `apps/web` monta `paginasDelModulo` bajo `/modulos/sucesos`. Los asserts de `src/web/index.test.ts` sobre `paginas` se reemplazan por los equivalentes sobre `paginasDelModulo` (no se afloja ninguno: se explica en la PR por qué cambian).
- La miga del expediente que incluye el suceso (y la vuelta en el teléfono al detalle) no es de este módulo: la hace T1-160 en `apps/web`. Si hace falta, esta tarea solo ajusta el texto de la miga de las páginas en `src/web/index.ts`.
- `pnpm verificar` y el e2e de sucesos (`pnpm --filter @crm/web e2e`) pasan.

## Fuentes

- Revisión de la PR #177 (T1-66), 2026-12-01.
- ADR 0010; skill `delta4c-dev:ui`; WCAG 2.2: 2.4.4.

## Notas

- Creada por T1-158 (2026-12-01). T1-161 depende de esta tarea para cambiar los `page.goto` del e2e por clics.
- Hecha (2026-12-16). Plan y decisiones:
  - **Aviso nuevo → detalle:** la confirmación (`Resultado` de `AvisoNuevo.tsx`) suma, junto a «Cargar otro aviso», el enlace «Ver el detalle del suceso» a `RAIZ_DEL_MODULO/<id>`, siempre (registrado, informado o fuera de la concesión). Se tocó `Resultado` solo con ese enlace para que el merge con la #347 (T1-131) sea simple. El texto no repite «Ver el suceso», que es el del aviso de la falla al informar (T1-105) y sus tests lo buscan por nombre exacto.
  - **Detalle → expediente:** un panel «Expediente» (técnico 8.3.2 y 8.3.3) al tope de la columna lateral con «Ver el expediente». No va en el encabezado porque el test del orden del teclado del detalle fija que los teléfonos de los avisos son lo primero que se enfoca.
  - **Tablero → consultas:** un panel «Consultas» en la columna lateral, con un `nav` «Consultas del módulo» y los tres enlaces con el texto de su miga. Por el mismo motivo (el test del orden del teclado del tablero: escenario, sucesos, «Ver más sucesos») no va en el encabezado. Se ve con el tablero cargado, también vacío y también para la CNRT, y también mientras carga o si falla la lectura del tablero (corrección de la revisión de la PR #351).
  - **Export `paginas`:** se dejó, con un comentario cierto, porque `index.test.ts` lo usa en tres asserts y la indicación de la tarea fue no cambiar asserts de tests existentes; el comentario de cabecera ahora dice que `apps/web` monta `paginasDelModulo`. Quitarlo (y reemplazar esos asserts) queda para una tarea que lo autorice.
  - Sin e2e nuevo: `apps/web/e2e` está fuera del alcance del módulo; T1-161 cambia los `page.goto` por clics en estos enlaces. El e2e de sucesos existente (axe y sin desborde a 375 y 1280 px en el tablero, el aviso, el detalle y el expediente) pasa con los enlaces nuevos.
  - **Correcciones de la revisión de la PR #351 (2026-12-16):** `SPEC.md` decía que `apps/web` monta `paginas`; ahora dice `paginasDelModulo`. El panel «Consultas» faltaba en las ramas de carga y de error del tablero: se renderiza también ahí, con dos tests nuevos (tablero en error y tablero cargando → se encuentra el `nav` «Consultas del módulo» con los tres enlaces) que fallaban antes del arreglo. Se verificó que el comentario de `paginas` en `src/web/index.ts` es cierto: fuera del módulo solo se importa `paginasDelModulo` (`apps/web/src/modulos.ts` y su test). El export `paginas` y los asserts de `index.test.ts` no se tocaron (quedan para una tarea humana).
  - La revisión con subagentes no se pudo lanzar (esta sesión no tiene herramienta de subagentes): se hizo la revisión con los criterios de `revisor-codigo` y `revisor-ui` sobre el diff.
