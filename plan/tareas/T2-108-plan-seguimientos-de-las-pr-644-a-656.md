---
id: T2-108
titulo: Plan: seguimientos de las PR #644 a #656
etapa: 2
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que pidió la sesión de revisión al leer las PR #644 a #656 y poner al día los registros.

## Criterio de aceptación

- Quedan cargadas T1-656 a T1-661.
- `plan/decisiones.md`, `plan/revision-final.md` y `plan/handoff-cierre.md` están al día con lo integrado hasta esta PR.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs`, sin errores.

## Notas

- **Una tarea que ya existía cambia:** T1-647 suma un criterio, que el error conserve su estado y su tiempo de espera.
- Ninguna deja de estar marcada para una persona ni cambia de módulo.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** media
- **Qué cambió:** se cargan seis tareas. La principal, T1-660, le muestra a quien confirma el acta de la red todas las correcciones hechas antes. Las otras: T1-656 y T1-657 (un evento que no llegó a otro módulo queda registrado, se puede volver a mandar y avisa), T1-658 y T1-659 (el registro de cuándo una línea dejó de poder operar) y T1-661 (quien recibe la exportación completa puede comprobarla sin nuestro programa). T1-647 suma un criterio. No cambia código.
- **Por qué es sensible:** quien confirma el acta es el segundo control antes de firmar, y el inventario firmado es la defensa del concesionario (contrato 9.6.7).
- **Qué mirar:** ¿están hechas T1-660 antes de la primera toma de posesión, T1-661 antes de la primera entrega real de una exportación, y T1-656 y T1-657 antes de producción?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
