---
id: T1-605
titulo: Plan: la pantalla de los pedidos de cierre de fotos va en bienes
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Que [T1-424](T1-424-web-ver-responder-y-retirar-los-pedidos-de-cierre-de-fotos-perdidas.md) se pueda tomar: estaba cargada en `apps/web`, y su pantalla va en `modulos/bienes/src/web` (ADR 0010).

## Criterio de aceptación

- T1-424 dice `modulo: modulos/bienes`. Su criterio de aceptación no cambia y sigue `lista`.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- Cambiar el módulo de una tarea ya cargada lo decide Lorenzo, como dejó dicho [T1-460](T1-460-plan-seguimientos-de-las-pr-454-a-468.md). Lo aprobó el 2026-12-29.
- La fila de `plan/decisiones.md` espera a la PR #587, que cambia ese archivo.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** media
- **Qué cambió:** T1-424, la pantalla para ver, responder y retirar los pedidos de cierre de fotos perdidas, pasa del módulo `apps/web` a `modulos/bienes`. No cambia su criterio ni código.
- **Por qué es sensible:** esa pantalla da por perdida evidencia del estado de los bienes recibidos (Contrato 6.3.5).
- **Qué mirar:** ¿la pantalla de T1-424 quedó en bienes y pide la confirmación de otra persona?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
