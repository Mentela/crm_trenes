---
id: T1-488
titulo: Base: una regla de la exportación no deja ver el valor si es asincrónica ni toca la clave
etapa: 1
modulo: plataforma/db
estado: lista
depende: [T1-479]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

[T1-479](T1-479-base-prioridad-alta-la-exportacion-puede-reservar-una-parte-de-una-columna.md) (PR #491) permite que una función decida qué sale en una columna. Quedan dos casos. Si la función es asincrónica y falla, la exportación da un error limpio, pero la promesa rechazada queda sin atender: Node escribe su mensaje, que puede citar el valor, y termina el proceso. Y con una regla sobre la clave primaria, las filas salen ordenadas por el valor original, y el orden da una pista.

## Criterio de aceptación

- Si una regla devuelve una promesa, la exportación falla como hoy y el rechazo de esa promesa queda atendido: no aparece en la consola ni termina el proceso. Con un test que la rechaza.
- Una regla sobre una columna de la clave primaria falla antes de escribir nada, con test.
- Sin reglas, el paquete sigue saliendo igual byte por byte. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; ADR 0015; REQ-PLA-011.

## Notas

- **Sensible:** datos personales. Prioridad baja: TypeScript impide una regla asincrónica salvo con un cast, y ninguno de los dos casos afecta a `eventos.outbox`.
- Pedida por la sesión de revisión en la PR #491, 2026-12-25.
