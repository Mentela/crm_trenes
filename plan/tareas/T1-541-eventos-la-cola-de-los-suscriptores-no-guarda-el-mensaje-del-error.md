---
id: T1-541
titulo: Eventos: la cola de los suscriptores no guarda el mensaje del error
etapa: 1
modulo: plataforma/eventos
estado: lista
depende: [T1-512, T1-537]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Cuando falla un suscriptor de un evento (`plataforma/eventos/src/despachador.ts`), pg-boss guarda el error entero en `pgboss.job.output`, y puede citar datos de una persona. En la cola de los webhooks, un envío rechazado ya deja solo un código, pero una falla de la base mientras se entrega deja el error entero. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Cuando falla un suscriptor, o la base durante la entrega a un webhook, lo que se le lanza a pg-boss lleva la clase y el código del error con `codigoDelError` de `@crm/nucleo` (T1-537), sin el mensaje, el detalle ni el error original. `pgboss.job.output` no lleva nada más.
- El error entero queda en el log en cada intento fallido, con el nombre y el id del trabajo.
- Los reintentos y los estados no cambian.
- Test con PostgreSQL: una falla de la base que cita el nombre de una persona no aparece en ninguna tabla, tampoco en las de pg-boss, y sí en el log. Uno por cada una de las dos colas.
- `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 4; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Pedida por la sesión de revisión en la PR #550, 2026-12-28.
