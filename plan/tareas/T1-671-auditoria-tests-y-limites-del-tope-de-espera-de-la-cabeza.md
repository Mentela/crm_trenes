---
id: T1-671
titulo: Auditoría: tests y límites del tope de espera de la cabeza
etapa: 1
modulo: plataforma/auditoria
estado: lista
depende: [T1-640]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

[T1-640](T1-640-auditoria-prioridad-alta-tope-general-de-espera-de-la-cabeza.md) puso un tope a la espera de la cabeza de la auditoría. Al probarla quedaron dos condiciones sin test propio y dos límites sin escribir.

## Criterio de aceptación

- `vencioLaEspera` tiene un test por cada condición por separado, el tiempo y el mensaje: sacar cualquiera de las dos hace fallar uno.
- El `SPEC.md` dice dos límites:
  - Si el reloj de la base salta, el tope se corre o el error sale como `57014` sin traducir. Nada queda guardado sin auditar.
  - Con escrituras cortas sin pausa, cerca del 2 % recibe 503, y la espera no respeta el orden de llegada.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; `plataforma/auditoria/src/tope.test.ts`

## Notas

- **Sensible, prioridad media.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Pedida por la sesión de revisión al leer la PR #641, 2026-12-31.
