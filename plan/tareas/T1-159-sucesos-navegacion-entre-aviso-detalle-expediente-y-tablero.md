---
id: T1-159
titulo: Sucesos: navegación entre aviso nuevo, detalle, expediente y tablero, y el export de páginas al día
etapa: 1
modulo: modulos/sucesos
estado: lista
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
