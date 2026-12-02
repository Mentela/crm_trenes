---
id: T1-191
titulo: Web: bien fuera de la concesión en la API de prueba y reloj por vencer, normal y compacto, en el sistema de diseño
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-102, T1-176]
requisitos: []
requiere_humano: false
---

## Objetivo

Dos seguimientos para `apps/web`:

- **#202 (T1-102).** La API de prueba de bienes (`apps/web/e2e/api-bienes-falsa.ts`) responde `fuera_de_la_concesion` cuando un bien no cae en un tramo, pero su inventario sintético solo tiene bienes dentro de los tramos o sin km: el rombo de un bien fuera de la concesión no tiene e2e.
- **#204 (T1-176), tanda whst5yb5d.** La página `/sistema-de-diseno` (`apps/web/src/paginas/SistemaDeDiseno.tsx`, panel «Relojes de plazo») muestra relojes normales y ninguno compacto. T1-176 agrega el estado «por vencer» en palabras (`.reloj__estado`, `--trigo-tinta`) y lo midió a mano en esa página; el e2e con axe no lo recorre en compacto.

## Criterio de aceptación

- La API de prueba de bienes tiene al menos un bien ubicado por ramal y km fuera de todo tramo de la concesión, y responde `tramo: null`, `situacion: null` y `estado: "fuera_de_la_concesion"` como la real (`modulos/bienes/src/aplicacion/capa.ts`).
- `apps/web/e2e/bienes.spec.ts` comprueba que ese bien se ve en la capa con el rombo y su nombre accesible (fuera de la concesión, con su km), a 375 y 1280 px, y axe sin violaciones.
- `/sistema-de-diseno` muestra un reloj «por vencer» normal y uno compacto (con el `compacto` de `RelojDePlazo`), y el e2e con axe del sistema de diseño mide contraste a 375 y 1280 px en los dos temas sobre los dos.
- `pnpm --filter @crm/web e2e` pasa. Ningún test existente se afloja.

## Fuentes

- Revisión de la PR #202 (T1-102) y de la tanda whst5yb5d (#204, T1-176), seguimientos del 2026-12-01.
- WCAG 2.2: 1.4.1, 1.4.3 y 1.4.11; estándar de UI y de e2e de delta4c-dev.
- Código en `origin/desarrollo` (`f0c899d`): `apps/web/e2e/api-bienes-falsa.ts`, `apps/web/e2e/bienes.spec.ts`, `apps/web/src/paginas/SistemaDeDiseno.tsx`. El reloj por vencer en palabras, en `origin/tarea/T1-176` (`plataforma/ui/src/componentes/RelojDePlazo.tsx`, notas de T1-176).

## Notas

- Creada por T1-186 (2026-12-01). Automática: depende de T1-102 (hecha) y de T1-176 (automática, PR #204 abierta).
- Las dos partes van juntas porque son del mismo módulo (CLAUDE.md: un solo módulo por tarea).
