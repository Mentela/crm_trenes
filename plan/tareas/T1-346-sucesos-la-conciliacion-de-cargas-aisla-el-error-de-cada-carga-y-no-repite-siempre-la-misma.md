---
id: T1-346
titulo: Sucesos: la conciliación de cargas de evidencia aísla el error de cada carga y una que falla siempre no frena a las demás
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: []
requisitos: [REQ-SUC-010]
requiere_humano: false
---

## Objetivo

Seguimiento de la revisión de la PR #358 (T1-334), 2026-12-16. `conciliarCargasDeEvidencia` (`modulos/sucesos/src/aplicacion/conciliacionDeCargasDeEvidencia.ts:236-259`) recorre las candidatas una por transacción, pero no aísla el error de cada una: si `tomar` o `conciliarUna` lanzan (una falla de la base al marcar, al auditar o al publicar el evento), la excepción corta toda la corrida y las cargas que seguían no se miran. Esa carga no queda marcada (la transacción vuelve atrás), así que `candidatas()` (`:92-115`, ordenadas por `iniciada_en` y `id`, sin cota inferior) la devuelve primera en cada corrida: una carga que falla siempre deja sin conciliar a todas las que vienen detrás (inanición). La falla del almacén ya se trata como desenlace (`fallida`); esto es lo que queda fuera de ese camino.

## Criterio de aceptación

- **Error aislado por carga.** Una excepción al conciliar una carga no corta la corrida: se registra (log del worker con el id de la carga, sin datos personales), la transacción de esa carga vuelve atrás y la corrida sigue con la siguiente. El resultado la informa aparte (por ejemplo `con_error: string[]`), sin confundirla con `fallidas` (que sí quedan marcadas). La señal de corte (`deps.senal`) se sigue respetando entre cargas.
- **Sin inanición.** Una carga que lanza en todas las corridas no impide que se concilien las que están detrás de ella en el orden, aunque haya más candidatas que el lote. Opciones: cota inferior por cursor (`iniciada_en`, `id`) que avanza dentro de la corrida y entre corridas, o contar los intentos fallidos y postergarla. Elegir la más simple y reversible y anotarla en Notas; si hace falta una columna nueva, migración del módulo.
- **Tests `REQ-SUC-010` nuevos en `src/aplicacion/conciliacionDeCargasDeEvidencia.test.ts`** contra PostgreSQL real:
  - con tres candidatas y la segunda haciendo lanzar a la conciliación (por ejemplo un almacén o un publicador que lanza solo para su id), la primera y la tercera quedan conciliadas y la segunda sin marca y en el resultado como error;
  - con más candidatas que el lote y la primera lanzando siempre, en corridas sucesivas se concilian todas las demás.
  Fallan con el código de hoy.
- Sin cambiar asserts de tests existentes (si alguno tuviera que cambiar, la tarea pasa a humana y se dice por qué). `pnpm verificar` en verde.

## Fuentes

- Revisión de la PR #358 (T1-334), 2026-12-16, hallazgo bajo.
- Técnico 8.3.4 (conciliación de cargas), como T1-334.
- Código leído en `origin/desarrollo` (`b7194b5`): `modulos/sucesos/src/aplicacion/conciliacionDeCargasDeEvidencia.ts` y su test; `modulos/sucesos/src/worker.ts`.

## Notas

- Creada el 2026-12-17 por [T1-345](T1-345-plan-seguimientos-de-las-pr-356-a-361.md).
- **Automática:** un archivo de aplicación del módulo y tests nuevos, sin cambiar asserts ni tocar otro módulo.
