---
id: T1-98
titulo: UI: catálogo de ramales por línea en el contexto de alcance (ADR 0014)
etapa: 1
modulo: plataforma/ui
estado: hecha
depende: [T1-15]
requisitos: []
requiere_humano: false
---

## Objetivo

Que el selector de alcance pueda ofrecer los ramales reales de cada línea sin que `@crm/ui` conozca ningún módulo, como decidió el [ADR 0014](../../docs/adr/0014-catalogo-de-ramales-en-el-alcance.md) (opción A).

## Criterio de aceptación

- `opcionesDeAlcance(permitido, catalogo?)` arma, por cada línea permitida, «Todos los ramales» (o «Todos tus ramales») y los ramales del catálogo de **esa** línea que permite el claim `ramales`. Sin catálogo se comporta igual que hoy (test).
- `ProveedorAlcance` acepta la prop `catalogo` (`{ estado: "cargando" | "error" | "listo", lineas: [{ codigo, ramales: [{ id, nombre }] }], motivo? }`) y expone en el contexto el estado de los ramales (cargando, error con motivo, sin ramales con motivo) en lugar de `ramalesPendientes`.
- `opcionVigente` acepta un ramal del catálogo que el claim permite y descarta uno que el claim no permite, aunque venga en el catálogo (test con un subcontratista de un ramal).
- La elección sigue siendo solo un filtro de vista: ningún permiso sale del catálogo, sale del token (REQ-PLA-006).
- `@crm/ui` no importa ningún módulo ni ninguna ruta de la API (`pnpm limites`).

## Fuentes

- [ADR 0014](../../docs/adr/0014-catalogo-de-ramales-en-el-alcance.md) y [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- `plataforma/ui/src/alcance/`
- T1-63 (Notas)

## Notas

- Creada por T1-97 (2026-11-28), con los seguimientos de la revisión de la etapa 1 que el dueño mandó resolver ateniéndose al pliego.

### Plan (2026-11-28)

1. Tests de `opcionesDeAlcance(permitido, catalogo?)`, `estadoDeRamales` y `opcionVigente` con catálogo (`alcance.test.ts`), y del contexto con la prop `catalogo` (`contexto.test.tsx`), con REQ-PLA-006 en el título donde aplica.
2. Código mínimo en `plataforma/ui/src/alcance/alcance.ts` y `contexto.tsx`; exportar los tipos nuevos en `src/index.ts`.
3. Línea en `docs/arquitectura.md` (primer dato de un módulo que entra a un contexto de la plataforma por prop).
4. `pnpm verificar`. Sin e2e: no hay pantalla nueva ni se toca `apps/web` ni `modulos/*/src/web` (el selector lo cambia T1-63).

### Hecho (2026-11-28)

- `CatalogoDeRamales` (`{ estado, lineas: [{ codigo, ramales: [{ id, nombre }] }], motivo? }`), `RamalDelCatalogo` y `EstadoDeRamales` en `alcance.ts`, exportados por `@crm/ui`.
- `opcionesDeAlcance(permitido, catalogo?)`: con catálogo `listo`, cada línea permitida ofrece «Todos los ramales» / «Todos tus ramales» y los ramales del catálogo de **esa** línea que permite el claim `ramales` (se compara contra `id`, como filtra la API en `ramalesPorLinea`; se muestra `Ramal <nombre>`). Ignora líneas ajenas a la concesión y ramales repetidos. Con un solo ramal permitido en la línea, se ofrece solo ese ramal (la regla de siempre del ramal único). Con catálogo `cargando` o `error` no hay ramales sueltos: cada línea con todos sus ramales; lo guardado no se pisa, y rige cuando llega el catálogo. Sin catálogo, idéntico a antes (test).
- `estadoDeRamales(permitido, catalogo?)`: `sin-catalogo`, `cargando`, `error` (con motivo), `sin-ramales` (con motivo: el del catálogo o uno según el claim) o `listo`.
- `ProveedorAlcance` acepta `catalogo` y expone `ramales: EstadoDeRamales`. **`ramalesPendientes` queda, marcado `@deprecated`**, y solo es `true` sin catálogo: `apps/web/src/shell/SelectorDeAlcance.tsx` lo lee y esta tarea no puede tocar `apps/web` (un solo módulo por tarea). T1-63 debe pasar el catálogo, usar `ramales` y borrar `ramalesPendientes` de `@crm/ui` (o abrir una tarea de `plataforma/ui` para borrarlo).
- Ningún permiso sale del catálogo: solo achica lo que el token permite (REQ-PLA-006); `opcionVigente` descarta un ramal del catálogo que el claim no permite (test con el subcontratista de C3 y F1 en el catálogo).
- `@crm/ui` no importa módulos ni rutas de la API (`pnpm limites` en verde).
- Para T1-63: los claims `ramales` y los `id` de `GET /red/ramales` tienen que coincidir exactamente (mayúsculas incluidas); el usuario de ejemplo de `@crm/identidad` tiene `C3` y los datos de prueba de `red-ferroviaria/src/web` usan `c3`.
- Verificación: `pnpm verificar` con la base `crm_t1_98`: lint, tipos, límites y trazabilidad en verde; tests 2800/2801. El único que falla, en las tres corridas, es `plataforma/db/src/plantilla.test.ts` «REQ-PLA-002: crear y borrar una base desde la plantilla tarda menos de 1 s» (2,2 s, 6,4 s y 3,9 s), un test de tiempo contra el Postgres que comparten los agentes en paralelo (load average 10 a 36). Solo, pasa (6/6). Este diff no toca `plataforma/db` ni nada que ese test use: no se aflojó ni se tocó.
- Revisión: sin herramienta para lanzar subagentes en esta sesión, la revisión de `revision/SKILL.md` se hizo en una pasada propia con el rol de `revisor-codigo` (sin problemas críticos ni altos). Riesgo menor anotado: un ramal con id literal `todos` daría la misma `clave` que «Todos los ramales» de su línea (no existe en la red).
