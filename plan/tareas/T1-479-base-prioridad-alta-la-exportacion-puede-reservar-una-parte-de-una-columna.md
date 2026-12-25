---
id: T1-479
titulo: Base: prioridad alta: la exportación puede reservar una parte de una columna
etapa: 1
modulo: plataforma/db
estado: lista
depende: []
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

`exportarEsquemaCompleto` (`src/exportacion.ts`) deja afuera tablas y columnas enteras. `eventos.outbox.datos` lleva, dentro del mismo objeto, datos comunes y datos que cada evento declara en `reservados`, como el legajo del conductor en un arrollamiento. Sin los datos reservados, hoy la columna sale completa. Sacarla entera perdería la historia de los eventos.

## Criterio de aceptación

- Quien exporta puede pasar, para una columna de una tabla, una función pura que recibe la fila y devuelve qué sale. Se aplica solo sin `incluirReservados`; con ellos, la columna sale completa: con test.
- Si la función falla, la exportación falla: nunca sale el valor sin tratar. Una regla para una tabla o una columna que no existe también la hace fallar.
- El manifiesto dice qué columnas se trataron y sus huellas verifican sobre lo que sale. El resultado sigue siendo determinista y por lotes.
- Sin reglas, el paquete sale igual que hoy, byte por byte. Una columna sin regla también. Si cambia el formato que fija el ADR 0015, va antes un ADR en `Propuesta` y la tarea pasa a `bloqueada`.
- Tests vistos en rojo. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; técnico 9.2.6; ADR 0015; REQ-PLA-011.

## Notas

- **Sensible, prioridad alta:** datos personales que salen de la empresa.
- Pedida por la sesión de revisión en la PR #480, 2026-12-25. La usa [T1-480](T1-480-worker-prioridad-alta-la-exportacion-final-reserva-lo-que-cada-evento-declara-reservado.md).
