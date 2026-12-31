---
id: T1-623
titulo: Acceso: prioridad alta: plazo de 30 días hábiles para resolver una solicitud y silencio del procedimiento
etapa: 2
modulo: modulos/acceso
estado: lista
depende: [T2-07]
requisitos: [REQ-ACC-002, REQ-ACC-033]
requiere_humano: true
---

## Objetivo

La Res. MEC 1984/2026 da 30 días hábiles para resolver cada solicitud de acceso y permite aplicar en forma provisional un procedimiento que la Secretaría de Transporte no contestó en 15 días hábiles. El sistema no tiene ninguno de los dos relojes. **Va antes de recibir la primera solicitud real.**

## Criterio de aceptación

- Presentar una solicitud, también si está incompleta, abre un reloj de 30 días hábiles administrativos desde su presentación, con `@crm/plazos` (test REQ-ACC-033).
- Solo suspende el plazo el requerimiento formal, que hace una persona con todas las observaciones y su constancia. La lista automática de faltantes es informativa: ni suspende ni cuenta, con test. Un segundo requerimiento responde 409, y la base también lo impide. Al cumplirse, el reloj sigue con los días que quedaban (tests REQ-ACC-033, con feriado y fin de semana en cada tramo).
- El sistema avisa antes del vencimiento y marca «vencido» sin aprobar ni rechazar. Una solicitud vencida se puede resolver y queda registrado el atraso (test REQ-ACC-033).
- Las solicitudes que ya estaban abiertas al desplegar la tarea también tienen su plazo, contado desde su presentación (test).
- Presentar una versión del procedimiento abre un reloj de 15 días hábiles. Vencido sin respuesta, queda «provisional» desde el día siguiente, nunca «aprobada», y vale también para sus cambios (test REQ-ACC-002).
- Se aplica la versión aprobada o, si no hay ninguna, la provisional. Si hay una aprobada, sigue rigiendo aunque un cambio quede provisional. Al aprobarse otra versión, la provisional deja de aplicarse. Cada solicitud guarda la versión con la que se tramitó y si era provisional (tests REQ-ACC-002).
- Pedir un requerimiento, darlo por cumplido y resolver exigen el rol `concesionario`. Un operador ve solo el plazo de sus solicitudes y no recibe datos de otro (tests de 403 y 404).
- Los eventos y el log no llevan el texto de las observaciones (Ley 25.326, art. 9), con test. `silencioVenceEl` deja de ser `null` para el procedimiento: se documenta en `SPEC.md` y se revisa quién lee ese evento.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita y publica su evento. Migración nueva, sin editar las aplicadas.
- REQ-ACC-002 y REQ-ACC-033 pasan a `Estado: hecho`, con un test que los nombre.

## Fuentes

- [Res. MEC 1984/2026](../../docs/normas/res-mec-1984-2026.md), anexo, arts. 3 y 6
- Contrato 7.2.3.1 y 7.2.3.2; [plan/requisitos/ACC.md](../requisitos/ACC.md)

## Notas

- Creada por [T1-622](T1-622-plan-la-res-mec-1984-2026-en-los-requisitos-de-acceso.md), 2026-12-29.
- **Sensible, prioridad alta:** son plazos con efecto legal frente a los operadores.
- «REQ-ACC-002: la AR también puede observar el procedimiento presentado, que no tiene silencio» (`src/http/respuesta-de-la-ar.test.ts`) afirma lo contrario de la norma, que se consiguió después. Su cambio se explica en la PR y va a la revisión final (tema 11). El que lo reemplaza exige el silencio y conserva que la AR puede observar dentro del plazo. No se quita ningún otro assert.
- «Interpretación: validar con el asesor»: la lista de faltantes no gasta la única suspensión.
- «Interpretación: validar con el asesor»: la norma no dice qué pasa si vencen los 30 días. El sistema no decide nada solo.
