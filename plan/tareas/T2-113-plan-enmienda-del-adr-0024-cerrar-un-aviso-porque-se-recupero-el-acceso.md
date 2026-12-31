---
id: T2-113
titulo: Plan: dos enmiendas del ADR 0024: cerrar porque se recuperó el acceso, y avisos que no son de un disco
etapa: 2
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Proponer dos enmiendas al [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md) y cargar las tareas que las aplican: un motivo de cierre más (enmienda 5), y dos avisos que no son de un disco (enmienda 6).

## Criterio de aceptación

- El ADR suma las dos enmiendas, sin cambiar lo ya escrito, y `plan/decisiones.md` las registra.
- Quedan cargadas T1-674, T1-678 y T1-675 para la primera, y T1-691 y T1-692 para la segunda.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs`, sin errores.

## Notas

- **Las decide Lorenzo:** la lista de motivos, y qué guarda e identifica a un aviso, son parte de lo que aceptó en el ADR 0024. Integrar esta PR es aceptar las dos.
- Si no se aceptan, no se integra: las tareas nuevas no llegan al plan y todo sigue como hoy. T1-689, T1-690 y T1-657 no se empiezan antes.
- **Cambian tres tareas que ya existían:** T1-689 sigue la enmienda 6 y espera a T1-674; T1-690 y T1-657 esperan a T1-691.
- La segunda enmienda se sumó el 2026-12-31, por pedido de la sesión de revisión al leer la PR #678.
- La fila del handoff sobre este tema la carga la PR #669. Al integrar esta, la próxima PR de plan la actualiza.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** el sistema avisa cuando no puede leer la carpeta donde arma las exportaciones, y una persona puede cerrar ese aviso eligiendo un motivo de una lista. Se propone sumar «se recuperó el acceso». T1-674 lo agrega a la base, T1-678 a la API y T1-675 a la pantalla. Se proponen además dos avisos nuevos: un envío interno o externo que agotó sus intentos, y una tarea diaria que no corrió. T1-689 los agrega a la base, T1-691 a la API y T1-692 a la pantalla; T1-657 y T1-690 los escriben. No cambia código.
- **Por qué es sensible:** hoy la auditoría, que no se corrige, puede decir que se borró una carpeta con datos personales cuando no se borró nada (Ley 25.326, art. 9). Y si no salen los avisos de vencimientos ante la CNRT, o un módulo no recibe un aviso de otro, nadie se entera.
- **Qué mirar:** ¿están hechas las ocho tareas antes de producción? ¿Sabe quien opera que ese motivo se elige recién después de mirar que adentro no quede ninguna exportación cortada? ¿Y que «ya no existe» es solo para una tarea o un suscriptor que se sacó del sistema?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
