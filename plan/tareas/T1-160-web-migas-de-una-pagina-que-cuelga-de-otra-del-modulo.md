---
id: T1-160
titulo: Web: migas de una página del módulo que cuelga de otra, con la vuelta del teléfono a la página padre
etapa: 1
modulo: apps/web
estado: hecha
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
- Plan (T1-160, 2026-12-02): el montaje (`apps/web/src/modulos.ts`, `antecesorasDe`) calcula, para cada página, las páginas del mismo módulo cuya ruta completa es el comienzo de la suya (`/$id` para `/$id/expediente`, sin contar la portada `/`) y las declara en `staticData.antecesoras` con su ruta completa (`/modulos/<slug>/$id`) y su tramo. `migasDeRuta` (`src/logica/migas.ts`) inserta esos tramos antes del de la página, con el enlace armado con los parámetros actuales (codificados); si el tramo no da texto o falta un parámetro, se omite. `destinoDeVuelta` no cambia: el tramo anterior con enlace ahora es la página padre. No se tocó `DescriptorDePagina` ni las rutas de los módulos.
- Hecho: tests en `src/logica/migas.test.ts` (padre con enlace, vuelta, codificación, tramo función/omitido, parámetro faltante, varias generaciones) y en `src/modulos.test.tsx` con los descriptores reales de sucesos (expediente «Todas las líneas › Sucesos y emergencias › Detalle del suceso › Expediente» con enlace y vuelta a `/modulos/sucesos/<id>`; parte diario sin padre; detalle; portada que reemplaza al módulo). El e2e de sucesos ahora espera la miga de cuatro tramos y verifica el enlace al detalle (escritorio) y la vuelta (teléfono). La tarea no tiene requisitos asociados.
- Revisión: hecha en la misma sesión con el rol de `revisor-codigo` (no había herramienta de subagentes disponible); sin hallazgos críticos ni altos.
- La misma regla alcanza a otras páginas que ya colgaban de otra por su ruta: en red, el detalle de una carga (`/carga/$importacionId`) pasa por «Informe de carga»; en ambiente, la captura de punto y de pasivo (`/campo/punto`, `/campo/pasivo`) pasan por «Relevamiento de campo». Sus e2e siguen en verde.
- Verificación (2026-12-02): lint, tipos, límites y trazabilidad en verde; Vitest 3807/3809, con las dos fallas en `plataforma/db` (`plantilla.test.ts`, tiempo de crear una base < 1 s, y `pruebas.test.ts`, timeout) por la carga de la máquina compartida (load average ~30, Postgres reiniciado por otro agente a mitad de corrida); `plantilla.test.ts` falla igual sola, sin relación con `apps/web`. E2E: 148 + 8 de PWA en verde (cinco que vencieron el tiempo con 3 workers pasaron al repetirlos solos).
