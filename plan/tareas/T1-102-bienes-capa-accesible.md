---
id: T1-102
titulo: Bienes: capa geográfica accesible y bienes fuera de la concesión por km
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-45]
requisitos: []
requiere_humano: false
---

## Objetivo

Corregir la capa geográfica de bienes (T1-45) para que se lea sin depender del color y no dibuje rangos que no existen.

## Criterio de aceptación

- Cada estado de tramo de la capa se distingue por algo más que el color (WCAG 1.4.1), y la leyenda usa las mismas muestras.
- Los bienes fuera de la concesión se muestran por km, no unidos en un rango que tape tramos concesionados (test con bienes fuera de la concesión a los dos lados de un tramo).
- La ubicación de los bienes de una página se resuelve sin una consulta a red por km repetido del mismo tramo.

## Fuentes

- Revisión de la PR #96
- `docs/arquitectura.md` (UI)

## Notas

- Creada por T1-97 (2026-11-28), con los seguimientos de la revisión de la etapa 1 que el dueño mandó resolver ateniéndose al pliego.
- Plan (2026-12-01, tamaño mediano, solo `modulos/bienes`): 1) marca por estado en la web (modelo + CSS) con test de
  que la tira y la leyenda usan las mismas clases; 2) lo fuera de la concesión agrupado por km en `agruparCapa`, con
  test de bienes a los dos lados de un tramo; 3) en `capaDeBienes`, reusar el tramo ya resuelto por RED para los km
  que caen por dentro de él, con test de integración que cuenta las consultas.
- Hecho:
  - WCAG 1.4.1: `MARCA_DE_ESTADO` y `clasesDeEstado` en `src/web/modelo.ts`. Cada estado tiene color
    (`--tono-del-estado`) y además una marca propia en `bienes.css`: lisa (en operación), rayada (sin operación),
    punteada (en traspaso), rombo (fuera de la concesión) y contorno (sin situación). La leyenda y la tira usan las
    mismas clases; se quitó `capa__tramo--punto`, que ya no se usa.
  - Fuera de la concesión por km: `agruparCapa` junta esos bienes en un punto `fuera|<ramal>|<km>` en vez de un rango
    del primero al último, que tapaba los tramos concesionados del medio. Se cambió la expectativa del test existente
    de `agruparCapa` (esperaba el rango `fuera|c3` 250–260, que es justo lo que esta tarea corrige).
  - Una consulta por tramo: `tramoQueContiene` (dominio, puro) ubica un km por dentro de un tramo ya resuelto de la
    página; `capaDeBienes` lo usa y sigue preguntando a RED los extremos (dos tramos contiguos comparten el km) y lo
    fuera de la concesión. Compara en metros, como RED.
  - Tests: `dominio/capa.test.ts`, `web/modelo.test.ts`, `web/Capa.test.tsx` y `http/capaUbicacion.test.ts`
    (PostgreSQL real, entorno propio), con REQ-BIE-008 en el título (la tarea no trae requisitos propios; REQ-BIE-008
    ya estaba hecho).
  - Revisión: sin herramienta de subagentes en la sesión; la hizo el mismo agente con los roles revisor-codigo y
    revisor-ui. Único ajuste: puntos de la marca «punteada» más grandes (se veían tenues). Captura a 1280 y 375 px.
- Pendiente fuera del alcance: la API falsa del e2e (`apps/web/e2e/api-bienes-falsa.ts`) no tiene bienes fuera de la
  concesión; cubrir el rombo por km en el journey requiere tocar `apps/web` (otra tarea). El journey de la capa pasa a
  375 y 1280 px.
