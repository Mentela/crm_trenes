---
id: T1-689
titulo: Operación: avisar de una entrega agotada y de una tarea diaria que no corrió
etapa: 1
modulo: plataforma/operacion
estado: lista
depende: [T1-571]
requisitos: []
requiere_humano: true
---

## Objetivo

La lista cerrada de tipos de aviso (`src/avisos.ts`) solo conoce restos y carpetas de una exportación. [T1-657](T1-657-worker-avisar-a-quien-opera-que-una-entrega-se-agoto.md) y [T1-690](T1-690-worker-avisar-a-quien-opera-que-una-tarea-diaria-no-corrio.md) necesitan dos más, y cada tarea toca un solo módulo.

## Criterio de aceptación

- El paquete conoce dos tipos nuevos: una entrega de eventos agotada y una tarea de una vez por día que no corrió.
- Hoy un problema se identifica por tipo, disco y ruta, pensados para archivos. La nota y el `SPEC.md` dicen con qué se identifica cada tipo nuevo: el suscriptor en uno y el nombre de la tarea en el otro. Dos workers que ven el mismo problema no abren dos avisos (test).
- El aviso de la tarea diaria lleva la fecha que se perdió. Ninguno lleva datos del evento ni el mensaje del error (test).
- Quien los usa puede saber cuáles de su tipo siguen abiertos, para cerrarlos solo cuando el problema ya no está (test).
- Los avisos de restos siguen igual: mismos tests, sin cambios.
- Si hace falta una migración, solo agrega. La exportación final sigue sin la máquina ni la ruta (test).
- La nota dice qué muestran hoy la ruta de la API y la pantalla con un tipo que no conocen. Si no se entiende, se propone la tarea de `apps/web`.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- ADR 0024, puntos 2 y 3, y sus enmiendas; REQ-PLA-004
- `plataforma/operacion/src/avisos.ts` y `SPEC.md`; `apps/web/src/logica/avisosDeOperacion.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Si algo de esto cambia lo que decide el ADR 0024, se frena y se escribe la enmienda: esa la integra Lorenzo.
- Comparte archivos con la enmienda de la PR #670. La que entre segunda se pone al día con la otra.
- Propuesta al preparar T1-657 y acordada con la sesión de revisión, 2026-12-31.
