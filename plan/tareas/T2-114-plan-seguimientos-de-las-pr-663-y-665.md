---
id: T2-114
titulo: Plan: seguimientos de las PR #663 y #665
etapa: 2
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que pidió la sesión de revisión al leer la PR #663 y poner al día los registros.

## Criterio de aceptación

- Quedan cargadas T1-679 a T1-682.
- `plan/revision-final.md` y `plan/handoff-cierre.md` están al día con lo integrado hasta esta PR.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs`, sin errores.

## Notas

- **Cambian tres tareas que ya existían:** T1-657 suma dos criterios y espera a T1-679; T1-662 nombra las internas y las externas, suma el cierre a mano y espera a T1-680; T1-670 suma el envío directo que se vuelve a guardar.
- Lo de `plataforma/eventos` va partido en dos, como permitió la revisión: primero lo que puede perder o repetir una entrega.
- T1-674, T1-675 y T1-678 son de la PR #670, que decide Lorenzo.
- Ninguna deja de estar marcada para una persona ni cambia de módulo.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** media
- **Qué cambió:** se cargan cuatro tareas. T1-679 hace que ninguna entrega agotada se pierda al arrancar el worker ni salga dos veces hacia un sistema externo. T1-680 ajusta lo que dice la lista de entregas agotadas y deja cerrar la que ya no tiene destinatario. T1-681 deja a la vista un derrame que llega con el incidente ya cerrado. T1-682 deja ver los avisos que la red rechazó. Cambian T1-657, T1-662 y T1-670. No cambia código.
- **Por qué es sensible:** si un evento no llega y nadie lo ve, dos módulos dicen cosas distintas, o falta una comunicación obligatoria (REQ-PLA-004).
- **Qué mirar:** ¿está hecha T1-679 antes de la primera suscripción externa? ¿Están hechas T1-657, T1-662, T1-679 y T1-680 antes de producción, y T1-681 y T1-682 antes de cargar datos reales?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
