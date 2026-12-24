---
id: T1-425
titulo: Web: el e2e de los avisos no depende de la carga de la máquina
etapa: 1
modulo: apps/web
estado: lista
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
