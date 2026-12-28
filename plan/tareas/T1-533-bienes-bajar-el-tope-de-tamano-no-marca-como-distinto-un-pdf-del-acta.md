---
id: T1-533
titulo: Bienes: bajar el tope de tamaño no marca como distinto un PDF del acta
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-409]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Desde [T1-409](T1-409-worker-pasa-el-tope-de-tamano-a-la-conciliacion-de-los-pdf-del-acta.md) el tope de tamaño de los PDF del acta se puede configurar. Si se baja con cargas cortadas sin conciliar, un PDF que se aceptó con el tope anterior queda `huella-distinta`, con una alerta de posible manipulación. Esa marca es final y queda en la auditoría.

## Criterio de aceptación

- La conciliación usa como tope el mayor entre el configurado y el tamaño registrado en la intención: un archivo del tamaño registrado se decide siempre por su huella.
- Un archivo más grande que los dos sigue quedando `huella-distinta`, con su alerta.
- Un test por caso: el tope se baja con una carga cortada pendiente, y el worker tiene un tope menor que la API. En los dos, el PDF legítimo no queda marcado como distinto (`buscarEnElAlmacen`, que hoy compara primero solo contra `tamanoMaximo`).
- `modulos/bienes/SPEC.md` deja de decir que `apps/worker` no pasa el tope. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2; REQ-BIE-006.

## Notas

- **Sensible, prioridad media:** hoy el valor es 50 en todos lados. No es condición de la primera toma de posesión mientras quede fijo. Mientras no esté, el handoff pide no bajarlo.
- Lleva la sección «Para la revisión final»: tema 9 (Evidencias que no se pueden borrar).
- Seguimiento de la revisión de la PR #544, 2026-12-28.
