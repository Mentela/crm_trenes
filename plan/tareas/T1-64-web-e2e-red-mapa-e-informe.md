---
id: T1-64
titulo: Web: ampliar el e2e de red al mapa y al informe de carga
etapa: 1
modulo: apps/web
estado: hecha
depende: [T1-17, T1-63]
requisitos: []
requiere_humano: false
---

## Objetivo

Sumar al journey de red las pantallas del mapa y del informe de carga, ya montadas por el descriptor del módulo.

## Criterio de aceptación

- e2e a 375 y 1280 px con axe: mapa con su alternativa en tabla e informe de carga con filas observadas.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- Skill `/delta4c-dev:e2e`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Plan (T1-64): solo e2e, sin código de producción. (1) La API de red de prueba (`apps/web/e2e/api-red-falsa.ts`)
  atiende también `GET /red/capa`, `/red/importaciones`, `/red/importaciones/:id` y `/red/relevar/{huecos,sin-dato}`
  con la forma de las respuestas reales y datos sintéticos, filtrando por las líneas del token y por la línea pedida
  (404 fuera del alcance). (2) `apps/web/e2e/red.spec.ts` suma cuatro tests, cada uno a 375 y 1280 px con axe.
- Hecho:
  - Journey del mapa: el dibujo se nombra con la descripción en palabras, la leyenda y la alternativa en tabla con los
    tres tramos (C3 operativo, F1 no operativo, U1 «Sin eje georreferenciado»); al elegir Belgrano y después el ramal
    C3 en el selector, la capa se pide de la línea y la tabla y el dibujo se filtran; el tramo del dibujo lleva a la
    ficha de su km medio.
  - Sin la capa (503): el mapa dice el motivo, no muestra la tabla y «Reintentar» trae el dibujo y la tabla.
  - Journey del informe de carga: importaciones con las observadas y rechazadas, lo que falta relevar con el detalle
    de cada lugar, el informe de la importación (totales que no cierran, filas rechazadas y observadas, filtro
    «Observadas» con página, fila, motivo y texto original, huecos) y la vuelta a la lista.
  - El operador elige Urquiza: el informe de carga pide `linea=urquiza` y muestra solo lo de esa línea.
- Hallazgo fuera de alcance (para una tarea de plataforma/ui): a 375 px, `/modulos/red/carga` tiene scroll horizontal
  de 56 px. El `<span class="oculto-visual">` del `<summary>` «Ver el lugar» de la tabla «Lo que falta relevar» tiene
  posición absoluta y se escapa de la región desplazable de la tabla, porque `.tabla-envoltura`
  (`plataforma/ui/src/componentes/tabla.css`) no establece un bloque contenedor. Arreglo sugerido:
  `position: relative` en `.tabla-envoltura`. Mientras tanto, ese paso del e2e exige no tener scroll horizontal solo
  en el escritorio (comentado en el test); el resto de las páginas lo exige a los dos anchos.
- Verificación: `pnpm verificar` en verde (318 archivos, 2971 tests) contra la base `crm_t1_64`;
  `pnpm --filter @crm/web e2e` en verde (136 tests).
- Revisión: en esta sesión no había herramienta para lanzar subagentes; la revisión de código y de UI del diff se hizo
  siguiendo los roles `revisor-codigo` y `revisor-ui`, sin problemas confirmados fuera del hallazgo de arriba.
