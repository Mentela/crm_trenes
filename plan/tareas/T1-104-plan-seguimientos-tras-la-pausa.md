---
id: T1-104
titulo: Plan: seguimientos de las revisiones de las PR 116 y 120 a 125, y pendientes del registro de decisiones
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Registrar en el plan lo que quedó abierto en las revisiones de las PR #116, #120, #121, #122, #123, #124 y #125 (revisión posterior de la sesión de revisión: T1-111), y las decisiones que la sesión del orquestador tomó con la regla de `plan/decisiones.md`.

## Criterio de aceptación

- T1-41 vuelve a `lista` con el alcance ampliado a `apps/worker/src/composicion.test.ts`.
- T1-103 suma el 403 para un rol reservado no habilitado y la auditoría de escrituras.
- Tareas nuevas: T1-105 a T1-114.
- `plan/decisiones.md` suma las decisiones y los pendientes.
- `pnpm tareas` y `pnpm trazabilidad` pasan.

## Fuentes

- Revisiones automáticas de las PR #116, #120, #122, #123 y #124; revisión de la sesión de revisión de #116 y #121.

## Notas

- Creada por la sesión del orquestador el 2026-11-30, al retomar después de la pausa por consumo.
- Revisión de la PR #126 (2026-11-30): T1-109 ya no depende de T1-103 (humana sin hacer; T0-30 inst. 9 y ADR 0012) sino de T1-113, nueva en `plataforma/ui`, que fija del lado del consumidor el contrato del 403 `rol-reservado-no-habilitado` en el cliente HTTP y hace que la cola sin conexión retenga los pedidos en vez de rechazarlos. El cambio del verificador (el 401 sale de `plataforma/identidad`, no de `apps/api`) pasa a T1-112, nueva, humana, que cubre los tres casos de `rolesReservadosValidos` y depende de T1-109 y T1-113; T1-103 depende de T1-112 y solo prueba la ruta. T1-107 pasa a `requiere_humano: true` (`plataforma/auditoria`, inst. 8). T1-106 depende de T1-41 (las dos tocan `apps/worker/src/composicion.test.ts`). Los títulos de T1-110 (acento grave) y T1-111 (159 caracteres) no pasaban `RE_TITULO` y se corrigieron. Verificado con un script sobre los frontmatter (reglas 8, 9 y 12 de T0-30): antes fallaba por T1-107, T1-109, T1-41/T1-106, T1-110 y T1-111; después solo quedan los títulos largos de T1-104 (el frontmatter de la tarea en curso no se cambia) y de T1-89, T1-93 y T1-96, previos a esta PR.
