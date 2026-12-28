---
id: T1-574
titulo: Sucesos: un cambio que no cambia nada no deja una fila, y las horas van al milisegundo
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-568]
requisitos: [REQ-SUC-008]
requiere_humano: true
---

## Objetivo

Tres detalles de la lista de cambios de [T1-496](T1-496-sucesos-prioridad-alta-el-expediente-dice-que-cambio-desde-que-se-informo-el-suceso.md): hay filas de más, y una corrección que no queda registrada.

## Criterio de aceptación

- `noAplica` en otro orden no deja filas: se compara por `dato`, como en la auditoría.
- `horaSuceso` y `horaConocimiento` se recortan al milisegundo al entrar, en el alta y en la edición. Hoy un `PATCH` que cambia solo los microsegundos se guarda sin versión, auditoría ni evento.
- Una magnitud nula y una vacía cuentan como iguales al editar: no sube la versión.
- Tests por ruta, atendidos con `crm_app`, en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.4.2 y 24.3.3; REQ-SUC-008.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- Decidida por la sesión de revisión en la PR #572, 2026-12-28, por delegación. Sin condición de fecha.
