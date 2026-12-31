---
id: T2-125
titulo: Plan: el ADR 0019 suma el reintento propio de la cola del modo degradado
etapa: 2
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

El ADR 0019 §3 dice que la cola entera va al log en cada fallo. [T1-658](T1-658-api-la-cola-del-modo-degradado-se-reintenta-sola.md) suma un reintento cada pocos segundos, que no repite lo que ya está escrito. Un ADR aceptado no lo cambia el código: lo cambia Lorenzo.

## Criterio de aceptación

- El ADR 0019 §3 tiene una nota que dice cuándo escribe la cola el reintento propio y cuándo la escriben los pedidos y el cierre. Ninguna línea existente cambia.
- La decisión está en `plan/decisiones.md`.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs`, sin errores.

## Notas

- **La integra Lorenzo:** cambia un ADR aceptado. La PR #692 espera a esta.
- La pidió la sesión de revisión al leer la PR #692, 2026-12-31. Está de acuerdo con el contenido.
- No cambia ninguna otra tarea.
- El texto de `plan/requisitos` no se toca.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** media
- **Qué cambió:** el ADR 0019 dice que los cambios del modo degradado que no se pudieron auditar se reintentan solos cada 10 segundos, y que ese reintento no repite en el log un error que ya está escrito. No cambia código.
- **Por qué es sensible:** si la auditoría no responde, el log es el único registro de que una línea quedó frenada o volvió (contrato 7.7.2; técnico 9.1.4).
- **Qué mirar:** ¿alcanza con que cada cambio quede completo en el log al menos una vez, y no en cada intento?
- **Si está mal:** se cambia la nota con otra PR y el reintento vuelve a escribir siempre. Ningún dato guardado cambia.
