---
id: T1-689
titulo: Operación: avisar de una entrega agotada y de una tarea diaria que no corrió
etapa: 1
modulo: plataforma/operacion
estado: lista
depende: [T1-571, T1-674]
requisitos: []
requiere_humano: true
---

## Objetivo

La lista cerrada de tipos de aviso (`src/avisos.ts`) solo conoce restos y carpetas de una exportación. [T1-657](T1-657-worker-avisar-a-quien-opera-que-una-entrega-se-agoto.md) y [T1-690](T1-690-worker-avisar-a-quien-opera-que-una-tarea-diaria-no-corrio.md) necesitan dos más, y cada tarea toca un solo módulo.

## Criterio de aceptación

- El paquete conoce dos tipos nuevos: una entrega de eventos agotada y una tarea de una vez por día que no corrió.
- Como dice la enmienda 6 del ADR 0024, el de la entrega se identifica por el suscriptor y el de la tarea por su nombre. No llevan máquina, disco ni ruta, y el nombre no se guarda en esas columnas: la base lo exige según el tipo (test). Dos workers que ven el mismo problema no abren dos avisos (test simultáneo).
- El aviso de la tarea diaria lleva la fecha que se perdió. Ninguno lleva datos del evento, la dirección del suscriptor ni el mensaje del error (test).
- Se cierran a mano con un motivo propio, «ya no existe», que no vale para los de un disco; los de un disco no valen para estos (tests).
- Quien los usa puede saber cuáles de su tipo siguen abiertos, para cerrarlos solo cuando el problema ya no está (test).
- Los avisos de restos siguen igual: mismos tests, sin cambios.
- Si hace falta una migración, solo agrega. La exportación final sigue sin la máquina ni la ruta, y lleva el nombre y la fecha (test).
- Lo que recibe hoy la API de `listarAvisos` no cambia para los de un disco. La API y la pantalla los suman en [T1-691](T1-691-api-los-avisos-que-no-son-de-un-disco-se-listan-y-se-cierran.md) y [T1-692](T1-692-web-los-avisos-que-no-son-de-un-disco-se-entienden.md).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- ADR 0024, enmienda 6 y puntos 2, 3, 4, 6 y 8; REQ-PLA-004
- `plataforma/operacion/src/avisos.ts` y `SPEC.md`; `apps/web/src/logica/avisosDeOperacion.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Propuesta al preparar T1-657 y acordada con la sesión de revisión, 2026-12-31.
- Ajustada el 2026-12-31 por [T2-113](T2-113-plan-enmienda-del-adr-0024-cerrar-un-aviso-porque-se-recupero-el-acceso.md): sigue la enmienda 6 del ADR 0024, que dice con qué se identifican y cómo se cierran, y espera a T1-674, que es del mismo paquete.
