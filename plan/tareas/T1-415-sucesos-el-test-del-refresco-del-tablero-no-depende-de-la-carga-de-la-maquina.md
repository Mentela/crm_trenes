---
id: T1-415
titulo: Sucesos: el test del refresco del tablero no depende de la carga de la máquina
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: []
requisitos: [REQ-SUC-034]
requiere_humano: false
---

## Objetivo

«REQ-SUC-034: vuelve a leer el tablero solo cada tanto y muestra lo nuevo sin recargar» (`src/web/TableroDeSucesos.test.tsx:308`) falla con la máquina cargada. El tablero del test se refresca cada 30 ms y a veces ya leyó la segunda página cuando el test mira la primera. Falló en las corridas locales de cuatro tareas y puede frenar el CI.

## Criterio de aceptación

- El test decide cuándo llega la segunda lectura, en lugar de competir con el reloj: por ejemplo, reteniendo esa respuesta hasta haber mirado la primera.
- No se afloja ni se quita ningún assert, ni cambia el título: primero se ve un suceso y después dos, sin recargar.
- Con el refresco anulado en producción (cambio temporal, revertido), el test queda en rojo.
- Se revisan con el mismo criterio los otros tests del archivo con `refresco: 30`.
- Diez corridas seguidas en verde con la máquina cargada. `pnpm verificar` en verde.

## Notas

- Apareció en T1-360, T1-389, T1-396, T1-398 y T1-401.
