---
id: T1-160
titulo: Web: migas de una página del módulo que cuelga de otra, con la vuelta del teléfono a la página padre
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-66]
requisitos: []
requiere_humano: false
---

## Objetivo

Que la miga del expediente de un suceso diga «… › Sucesos › Detalle del suceso › Expediente» y que «Volver» en el teléfono lleve al detalle, no a la portada del módulo (revisión de la PR #177). Hoy cada página de un módulo se registra como hija directa de la raíz del módulo (`rutasDeModulos` y `rutaDePagina` en `apps/web/src/modulos.ts`) y suma un solo tramo, así que `/$id/expediente` no pasa por `/$id`.

## Criterio de aceptación

- Cuando la ruta de una página del módulo empieza con la ruta completa de otra página del mismo módulo (`/$id/expediente` y `/$id`), las migas incluyen el tramo de esa página, con su enlace armado con los parámetros actuales, entre el módulo y la página actual. Se resuelve en `apps/web` (`src/modulos.ts` o `src/logica/migas.ts`), sin cambiar `DescriptorDePagina` de `plataforma/ui` ni las rutas que declaran los módulos. Si el tramo padre es una función de los parámetros y no devuelve texto, se omite.
- `destinoDeVuelta` (la flecha «Volver» de la cabecera en el teléfono, `src/shell/Cabecera.tsx`) lleva a la página padre.
- Tests unitarios en `src/logica/migas.test.ts` (o el test de `modulos.ts`): el expediente de sucesos da «Alcance › Sucesos › Detalle del suceso › Expediente», el tramo del detalle enlaza a `/modulos/sucesos/<id>` y la vuelta apunta ahí; una página sin padre (el parte diario) sigue igual; la portada del módulo sigue reemplazando al tramo del módulo.
- `pnpm verificar` y el e2e (`pnpm --filter @crm/web e2e`) pasan.

## Fuentes

- Revisión de la PR #177 (T1-66), 2026-12-01.
- `docs/diseno/layout-panel.md` (migas); ADR 0010.

## Notas

- Creada por T1-158 (2026-12-01). Es la parte de la navegación de T1-159 que no cabe en `modulos/sucesos`.
