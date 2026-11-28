---
id: T1-90
titulo: UI: catálogo de ramales por línea en el contexto de alcance (ADR 0014)
etapa: 1
modulo: plataforma/ui
estado: lista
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

- Creada por T1-89 (2026-11-28), con los seguimientos de la revisión de la etapa 1 que el dueño mandó resolver ateniéndose al pliego.
