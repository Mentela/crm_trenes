---
id: T1-425
titulo: Web: el e2e de los avisos no depende de la carga de la máquina
etapa: 1
modulo: apps/web
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

«se apilan abajo a la derecha en una región polite, se cierran con su botón o con Esc» (`apps/web/e2e/cuenta.spec.ts:171`) falla a 1280 px con la máquina cargada. El aviso de éxito se va solo a los seis segundos, y el test a veces llega tarde a cerrarlo. Falló en las tres corridas completas de T1-404 y, sin esos cambios, dos de dos.

## Criterio de aceptación

- El test controla el reloj de la página, en lugar de competir con los seis segundos.
- No se afloja ni se quita ningún assert: los avisos se apilan, Esc cierra el más nuevo y el botón, el que se elija.
- El cierre automático a los seis segundos sigue probado.
- Diez corridas seguidas en verde con la máquina cargada, a 375 y 1280 px. `pnpm verificar` en verde.

## Notas

- Apareció en T1-404, PR #440.
- **Qué se hizo (2026-12-25):** solo cambia `apps/web/e2e/cuenta.spec.ts`; el código de la aplicación queda igual. Los dos tests de «avisos flotantes» abren la página con el reloj detenido (`page.clock.install` y `pauseAt` antes de navegar, Playwright 1.63.0). No se subió ningún tiempo de espera.
- **`install()` solo no alcanzaba:** deja el reloj andando. Por eso el test de los seis segundos, que ya lo usaba, tenía la misma carrera entre abrir los avisos y contarlos; se arregló también.
- **axe con el reloj detenido se colgaba,** porque usa `setTimeout(…, 0)` encadenados. Mientras analiza, el test adelanta el reloj de a 1 ms, con una pausa real de 20 ms por paso: en los 30 s que dura como máximo el test no se llega a 1,5 s de la página, lejos de los seis.
- **Asserts:** no se quitó ninguno. El test de los seis segundos adelantaba 6500 ms y esperaba un aviso; ahora exige que a los 5999 ms sigan los dos y que a los 6000 quede uno.
- **Sigue fallando cuando debe** (cambios temporales en `plataforma/ui`, ya revertidos; en rojo a 375 y 1280 px): sin cierre automático y con una duración de 5 s, falla el de los seis segundos; con Esc cerrando el más viejo, falla el de la pila.
- **La carrera:** con una pausa temporal de 8 s antes de medir, el test viejo de la pila falla en los dos anchos y el nuevo pasa.
- **Otros e2e:** los avisos flotantes solo se abren en `cuenta.spec.ts` y `tactil.spec.ts`; este último usa el de error, que no se va solo. No hay otro con el mismo problema.
- **Verificación:** diez corridas seguidas de los dos tests en verde a 375 y 1280 px, con dos procesos ocupando la CPU y carga de 6,5 a 14,8 en 4 núcleos. `cuenta` y `tactil` completos: 28 en verde. `pnpm lint`, tipos, límites y trazabilidad en verde; vitest de `apps/web`: 312 en verde.
- **Sin correr acá:** la suite completa con cobertura y el resto de los e2e quedan para el CI. La revisión la hizo el mismo agente: en esta sesión no había subagentes para una independiente.

## Para la revisión final

- **Tema:** 11. Asserts cambiados en tests existentes
- **Prioridad:** media
- **Qué cambió:** en `apps/web/e2e/cuenta.spec.ts`, «los de error no se van solos; los demás, a los seis segundos» exigía que quedara un solo aviso tras adelantar 6,5 s un reloj que además seguía andando; ahora exige que sigan los dos a los 5,999 s y que quede uno a los 6 s, con el reloj detenido. «se apilan abajo a la derecha…» exige lo mismo que antes, también con el reloj detenido.
- **Por qué es sensible:** toca tests que ya existían; si quedaran más débiles, un aviso podría cerrarse antes de tiempo o no cerrarse sin que estos tests lo notaran.
- **Qué mirar:** ¿está bien que el test exija exactamente seis segundos, de modo que cambiar esa duración obligue a cambiar también el test?
- **Si está mal:** se corrige en el test; esta PR no cambia la pantalla ni la duración de los avisos.
