---
id: T1-593
titulo: API: una respuesta que falla al enviarse no le muestra el error al usuario
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-581, T1-592]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Si un gancho `onSend` falla, y falla otra vez al enviar la respuesta de error, Fastify le manda al cliente el mensaje del error. Se leyó en su código al revisar [T1-581](T1-581-api-prioridad-alta-un-error-no-controlado-no-deja-datos-de-personas-en-el-log.md). Hoy ningún gancho lo provoca, pero uno nuevo lo haría sin que nadie lo note, y el mensaje de la base puede citar a una persona. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- La respuesta sale siempre como un `problem+json` fijo, sin el mensaje, con el mismo `traceId` que queda en el log.
- Test visto en rojo antes: un gancho que falla las dos veces con un error de PostgreSQL que cita a una persona. El nombre no está en la respuesta ni en el log, y con el `traceId` se encuentra la falla.
- `apps/api` usa `sinErroresEnteros` de `@crm/nucleo/errores-en-registros` y borra su copia. Los tests de `fallasEnElLog.test.ts` y `log.test.ts` siguen iguales.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 9; RFC 9457; REQ-PLA-003.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #599, 2026-12-29, por delegación.
