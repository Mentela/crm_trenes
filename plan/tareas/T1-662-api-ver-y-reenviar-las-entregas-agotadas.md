---
id: T1-662
titulo: API: ver y reenviar las entregas agotadas
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-656]
requisitos: []
requiere_humano: true
---

## Objetivo

[T1-656](T1-656-eventos-una-entrega-agotada-queda-a-la-vista-y-se-puede-reencolar.md) registra las entregas que agotaron sus intentos y deja el reenvío como caso de uso, sin ruta. Quien reciba el aviso de [T1-657](T1-657-worker-avisar-a-quien-opera-que-una-entrega-se-agoto.md) no tiene cómo reenviar.

## Criterio de aceptación

- Una ruta lista las entregas agotadas, por páginas: el suscriptor, el tipo de evento, cuántos intentos, desde cuándo y el código del error. Sin los datos del evento ni el mensaje del error (test).
- Otra ruta reenvía una. Queda auditado quién lo hizo y cuándo.
  - Una que no existe da 404. Una que ya no está pendiente da 409 y no la vuelve a mandar.
  - Dos pedidos a la vez la mandan una sola vez (test simultáneo).
- **Solo para el rol `administracion`, con toda la concesión en su alcance,** como los avisos de operación ([T1-571](T1-571-api-leer-y-cerrar-los-avisos-de-operacion.md)). Los demás reciben 403, también con roles combinados; el que tiene el alcance limitado a una línea o a un ramal, 404 (tests).
- Tests por ruta, atendidos con `crm_app`. OpenAPI al día.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-004; Ley 25.326, art. 9
- `apps/api/src/avisosDeOperacion.ts`, como ejemplo

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- La pantalla puede ir después, en otra tarea.
- Pedida por la sesión de revisión al leer la PR #659, 2026-12-30.
