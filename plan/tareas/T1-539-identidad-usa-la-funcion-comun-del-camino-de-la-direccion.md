---
id: T1-539
titulo: Identidad: usa la función común del camino de la dirección
etapa: 1
modulo: plataforma/identidad
estado: lista
depende: [T1-527, T1-537]
requisitos: [REQ-PLA-001, REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Que haya una sola regla para sacar los datos de una dirección. Identidad deja su copia (`src/direccion.ts`) y usa la de `@crm/nucleo`.

## Criterio de aceptación

- La auditoría de las rutas reservadas y las respuestas 401 y 403 guardan lo mismo que hoy: los tests de [T1-527](T1-527-identidad-lo-que-sigue-al-camino-de-la-direccion-no-queda-en-la-auditoria.md) pasan sin tocarlos.
- No queda otra copia de la regla en el paquete. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 4; contrato 24.3.3; REQ-PLA-001 y REQ-PLA-003.

## Notas

- **Sensible, prioridad baja:** decide qué queda en la auditoría. Lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Pedida por la sesión de revisión en la PR #549, 2026-12-28.
