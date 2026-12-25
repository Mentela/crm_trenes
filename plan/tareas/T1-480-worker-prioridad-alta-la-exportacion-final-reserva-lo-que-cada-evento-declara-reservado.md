---
id: T1-480
titulo: Worker: prioridad alta: la exportación final reserva lo que cada evento declara reservado
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-479]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

La exportación completa, pedida sin los datos reservados, saca `eventos/outbox.csv` con `datos` entero, también lo que cada evento declara en `reservados`. La entrega a un sistema externo ya lo saca con `quitarReservados`. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Sin los datos reservados, `datos` de `eventos.outbox` sale sin las rutas que la fila declara en `reservados`, con la regla de [T1-479](T1-479-base-prioridad-alta-la-exportacion-puede-reservar-una-parte-de-una-columna.md) y las mismas rutas que usa `quitarReservados` de `@crm/eventos`. Vale para los eventos de todos los módulos.
- Con los datos reservados, sale completo.
- Si `reservados` nombra un campo que el evento no trae, o tiene una forma inesperada, no sale nada en claro: sale «[reservado]» en lugar del objeto entero, y el manifiesto dice que la columna se trató. La regla es sincrónica y no lanza nunca: si lanzara, el pedido fallaría en cada intento (sesión de revisión, PR #491).
- El archivo deja ver que había un dato y cuál era, como «[reservado]» en las demás exportaciones. `quitarReservados` borra la clave: si se usa, se tiene que notar de otra forma.
- Se revisa si los datos del evento se copian en otra tabla que también se exporta: entregas a sistemas externos, trabajos de la cola y tablas de otros módulos. Si hay copias, se tratan igual o se listan en Notas.
- Con test: un evento con `reservados`, por ejemplo `sucesos.arrollamiento-registrado`, exportado de las dos formas, y el valor buscado en todos los archivos del paquete.
- El manifiesto lo dice y el paquete verifica. Si cambia el formato que fija el ADR 0015, va antes un ADR en `Propuesta` y la tarea pasa a `bloqueada`. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; técnico 9.2.6; ADR 0015; REQ-PLA-011.

## Notas

- **Sensible, prioridad alta:** datos personales que salen de la empresa.
- Pedida por la sesión de revisión en la PR #480, 2026-12-25.
