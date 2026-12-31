---
id: T2-113
titulo: Plan: enmienda del ADR 0024, cerrar un aviso porque se recuperó el acceso
etapa: 2
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Proponer una enmienda al punto 6 del [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md) y cargar las tareas que la aplican.

## Criterio de aceptación

- El ADR suma la enmienda, sin cambiar lo ya escrito, y `plan/decisiones.md` la registra.
- Quedan cargadas T1-674, T1-678 y T1-675.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs`, sin errores.

## Notas

- **La decide Lorenzo:** la lista de motivos es parte de lo que aceptó en el ADR 0024. Integrar esta PR es aceptarla.
- Si no se acepta, no se integra: las tareas no llegan al plan y todo sigue como hoy.
- La fila del handoff sobre este tema la carga la PR #669. Al integrar esta, la próxima PR de plan la actualiza.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** el sistema avisa cuando no puede leer la carpeta donde arma las exportaciones, y una persona puede cerrar ese aviso eligiendo un motivo de una lista. Se propone sumar «se recuperó el acceso». T1-674 lo agrega a la base, T1-678 a la API y T1-675 a la pantalla. No cambia código.
- **Por qué es sensible:** hoy la auditoría, que no se corrige, puede decir que se borró una carpeta con datos personales cuando no se borró nada (Ley 25.326, art. 9).
- **Qué mirar:** ¿están hechas las tres tareas antes de producción? ¿Sabe quien opera que ese motivo se elige recién después de mirar que adentro no quede ninguna exportación cortada?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
