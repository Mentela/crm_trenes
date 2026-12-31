---
id: T1-692
titulo: Web: los avisos que no son de un disco se entienden
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-691, T1-675]
requisitos: []
requiere_humano: true
---

## Objetivo

La pantalla de los avisos explica restos y carpetas de una exportación. Los de [T1-691](T1-691-api-los-avisos-que-no-son-de-un-disco-se-listan-y-se-cierran.md) son otra cosa: algo que no salió.

## Criterio de aceptación

- El de la entrega agotada dice qué parte del sistema no recibió avisos y qué hacer. El de la tarea diaria dice cuál no corrió y de qué fecha (tests).
- No hablan de borrar una carpeta ni de datos sin cifrar.
- El de la tarea diaria no dice que el worker puede estar apagado porque pasó una hora: se revisa una vez por día (test).
- El cierre a mano ofrece solo «ya no existe», y aclara que antes hay que comprobar que de verdad se sacó del sistema (test).
- Pasa por el flujo de pantallas del repo, con su test e2e.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md), enmienda 6; REQ-PLA-004
- `apps/web/src/logica/avisosDeOperacion.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Pedida por la sesión de revisión al leer la PR #678, 2026-12-31.
