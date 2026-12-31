---
id: T2-121
titulo: Worker: la tarea y el suscriptor de la fiscalización de operadores
etapa: 2
modulo: apps/worker
estado: lista
depende: [T2-119]
requisitos: [REQ-ACC-020, REQ-ACC-021]
requiere_humano: true
---

## Objetivo

[T2-119](T2-119-acceso-condiciones-y-aptitud-de-los-operadores-y-su-material-rodante.md) avisa los vencimientos con una tarea programada y toma de STC si el equipo de cada locomotora es compatible. El worker todavía no registra ninguna de las dos: nadie recibe el aviso de 30 días y tráfico no se entera de que un operador dejó de ser apto.

## Criterio de aceptación

- El worker registra `crearTareasDeAcceso` y `crearSuscriptoresDeAcceso`. La composición lo exige (test).
- Con el worker real, una condición que vence avisa 30 días antes y al vencer publica `acceso.operador.aptitud` una sola vez (tests).
- Un evento `stc.terminal.compatibilidad` llega al módulo y, repetido, no cambia nada (test).
- Con la auditoría ocupada o el worker apagado a esa hora, no se pierde ni se repite nada: lo que faltó sale en la corrida siguiente (tests).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-ACC-020 y REQ-ACC-021; técnico 5.6; ADR 0009

## Notas

- **Sensible, prioridad alta, antes de que tráfico use la aptitud.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Va antes de que STC publique la compatibilidad (T2-66): un evento anterior al suscriptor no llega.
- Creada al partir T2-17, 2026-12-31.
