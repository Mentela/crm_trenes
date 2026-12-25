---
id: T1-415
titulo: Sucesos: el test del refresco del tablero no depende de la carga de la máquina
etapa: 1
modulo: modulos/sucesos
estado: hecha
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
- **Qué se hizo (2026-12-24):** solo cambia `src/web/TableroDeSucesos.test.tsx`. El test retiene la respuesta con lo nuevo (`demorada`, que ya estaba en el archivo y pasa a nivel de módulo), mira que siga habiendo un suceso, la suelta y espera los dos. Los títulos y los `expect` que había quedan igual; se agregan dos. No se subió ningún tiempo de espera.
- **Retener la segunda lectura no alcanzaba.** Con el refresco anulado (`refetchInterval: false` en la consulta de la primera página, cambio temporal ya revertido) el test viejo quedaba en verde: 4 de 4 corridas con la máquina cargada. Si entre leer y dibujar pasan más de 30 ms, la consulta nace vencida por `staleTime` y pide una segunda vez sin que haya intervalo. Eso pasa una sola vez, al habilitarse; por eso lo nuevo llega recién en la tercera lectura (`LECTURA_PERIODICA`).
- **Con el refresco anulado, ahora queda en rojo:** 3 de 3 corridas, con `expected 2 to be 3`.
- **La carrera:** el test viejo falló en la primera corrida de esta tarea (`expected … to have a length of 1 but got 2`), con la máquina cargada por otros agentes. El nuevo pasa aun con una pausa temporal de 150 ms antes de mirar la lista.
- **Los otros tests con `refresco: 30`:**
  - «si una lectura periódica falla…» no compite con el reloj, pero podía ponerse en verde por la misma relectura única. Ahora falla desde la tercera lectura, con los mismos `expect`; con el refresco anulado queda en rojo (3 de 3).
  - «sin permiso, no vuelve a pedir…» y «un pedido que la API rechaza (400, 404)…» quedan como estaban: comprueban que no haya más pedidos, así que la carga no los pone en rojo. Haciendo que la pantalla repita también esos errores (temporal, revertido), los dos quedan en rojo.
- **Verificación:** diez corridas seguidas del archivo en verde (51 tests cada una), con carga de 7,5 a 9 en 4 núcleos. `pnpm lint`, tipos, límites y trazabilidad en verde; `modulos/sucesos` completo: 98 archivos y 1254 tests en verde.
- **Sin correr acá:** la suite completa con cobertura y los e2e quedan para el CI, porque solo cambia un archivo de tests del módulo. La revisión la hizo el mismo agente: en esta sesión no había subagentes para una independiente.
- **Queda fuera:** «con tres páginas cargadas…» (`REFRESCO` de 200 ms) y «al actualizar la lista con éxito…» (400 ms) todavía dependen de márgenes de reloj. No fallaron en las diez corridas; si aparecen en rojo con carga, corresponde otra tarea.

## Para la revisión final

- **Tema:** 11. Asserts cambiados en tests existentes
- **Prioridad:** media
- **Qué cambió:** en `modulos/sucesos/src/web/TableroDeSucesos.test.tsx`, dos tests de REQ-SUC-034. «vuelve a leer el tablero solo cada tanto…» exigía un suceso y después dos; ahora exige además que el tablero se haya pedido tres veces y que siga habiendo uno hasta que llega la respuesta. «si una lectura periódica falla…» exige lo mismo que antes, pero la API simulada falla desde la tercera lectura y no desde la segunda.
- **Por qué es sensible:** toca tests que ya existían; si quedaran más débiles, el tablero podría dejar de actualizarse solo sin que ningún test lo note.
- **Qué mirar:** ¿alcanza con que el test exija una tercera lectura para dar por probado que el tablero se actualiza solo?
- **Si está mal:** el Centro de Control podría ver sucesos y relojes viejos sin aviso. Se corrige en el test; esta PR no cambia la pantalla.
