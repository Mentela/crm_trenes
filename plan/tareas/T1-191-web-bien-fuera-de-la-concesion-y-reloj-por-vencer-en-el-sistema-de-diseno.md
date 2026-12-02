---
id: T1-191
titulo: Web: bien fuera de la concesión en la API de prueba y reloj por vencer, normal y compacto, en el sistema de diseño
etapa: 1
modulo: apps/web
estado: hecha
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

### Plan y resultado (2026-12-02)

1. Tests primero (rojos antes del código): en `apps/web/e2e/bienes.spec.ts`, «REQ-BIE-008: un bien fuera de la concesión se ve en la capa como un rombo en su km, con su nombre accesible» (forma de la respuesta de la API de prueba, nombre accesible de la tira, rombo girado 45° y visible, fila de la tabla, axe y sin scroll horizontal); en `apps/web/e2e/shell.spec.ts`, «el reloj por vencer, normal y compacto, dice su estado en palabras con contraste AA en los dos temas».
2. `apps/web/e2e/api-bienes-falsa.ts`: el bien sintético `bie_terraplen_c12` (ramal C12, km 45,300, sin tramo). Va en otro ramal para no cambiar el nombre accesible del ramal C3 que afirma el journey. La capa de prueba ya respondía `tramo: null`, `situacion: null` y `estado: "fuera_de_la_concesion"` como `modulos/bienes/src/aplicacion/capa.ts`; faltaba el bien.
3. `/sistema-de-diseno`: un ejemplo «Compacto, en tarjetas y listas» en el panel de relojes con un reloj por vencer `compacto` (técnico 8.3.1, 24 h), con el margen de una tarjeta (`.diseno__relojes-compactos`, solo tokens).
4. Contraste: el e2e nuevo acota axe a `.reloj--por-vencer` con `color-contrast` y exige, en tema claro y oscuro, cero violaciones, cero `incomplete` y que los dos «por vencer» estén entre los nodos medidos; corre a 375 y 1280 px. La página entera con todas las normas y los dos temas la sigue midiendo el test del sistema de diseño (que ahora incluye el compacto).
5. Test existente: «el sistema de diseño muestra los componentes base…» contaba `.reloj--por-vencer` = 1; con el compacto hay dos. Se cambió a un reloj normal por estado (`:not(.reloj--compacto)`) más exactamente un compacto y que sea por vencer: afirma más que antes, no menos.
6. Revisión: no hay herramienta de subagentes en esta sesión; la revisión de `revision/SKILL.md` se hizo en el mismo contexto con los criterios de `revisor-codigo` y `revisor-ui`, y capturas a 375 y 1280 px en los dos temas. Ajuste que salió de las capturas: el ejemplo compacto toma el ancho de lectura (con 52ch la norma quedaba cortada) y en el teléfono no suma margen al que ya trae el reloj.
7. Verificación (sobre `origin/desarrollo` integrado): `pnpm verificar` en verde (biome, tipos, límites ok, trazabilidad ok, 405 archivos y 4052 tests de Vitest) y `pnpm --filter @crm/web e2e` en verde (152 passed, a 375 y 1280 px). Una corrida anterior con la máquina muy cargada por otros agentes falló en dos tests de tiempo de `plataforma/` (REQ-PLA-002 y REQ-PLA-007) y en algunos e2e por timeout; pasaron al repetirlos sin carga y no tocan este cambio.
8. Sin requisitos propios (`requisitos: []`); el e2e nuevo de la capa cubre REQ-BIE-008, que ya estaba `hecho`.
