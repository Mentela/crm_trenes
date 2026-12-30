---
id: T1-658
titulo: API: la cola del modo degradado se reintenta sola
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-646]
requisitos: [REQ-STC-002, REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Si la auditoría está ocupada cuando una línea deja de poder operar, o vuelve a poder, el cambio espera en la cola ([T1-646](T1-646-api-prioridad-alta-un-cambio-del-modo-degradado-sin-auditar-queda-en-la-cola.md)). Se reintenta solo cuando llega un pedido de operación, o al cerrar la API. Si no llega ninguno, queda en la memoria y en el log aunque la auditoría ya esté libre.

## Criterio de aceptación

Tests vistos en rojo antes, con la auditoría tomada por otra conexión.

- Mientras la cola tenga algo, se reintenta cada tanto sin que llegue ningún pedido. Con la cola vacía no hay ningún temporizador.
- Hay un solo temporizador y un solo intento en curso a la vez, también si llega un pedido en ese momento. Cada cambio se audita una vez y en orden.
- El temporizador no mantiene vivo el proceso y se corta al cerrar: después del tope del cierre no empieza ningún registro.
- Un error que se repite no llena el log.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.7.2; técnico 9.1.4; ADR 0019
- `apps/api/src/modoDegradado.ts`

## Notas

- **Sensible, prioridad media.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Se toma después de las de prioridad alta: hoy no se pierde nada, porque el cambio también está en el log.
- Pedida por la sesión de revisión al leer la PR #652, 2026-12-30.
