---
id: T1-599
titulo: Sucesos: prioridad alta: anular un vínculo con un convenio cargado por error
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-405]
requisitos: [REQ-SUC-028]
requiere_humano: true
---

## Objetivo

Desde [T1-405](T1-405-sucesos-un-convenio-de-pasajeros-cuenta-como-operador-en-la-investigacion-y-en-el-cierre.md), un convenio mal elegido o puesto en el suceso equivocado hace contar un operador que no hubo, y el suceso no se puede cerrar. El vínculo no se cambia ni se borra. Registrar un operador falso para poder cerrarlo no es una salida. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- **Antes de escribir código:** si el vínculo ya tiene una demanda o una comunicación enviada, la tarea propone qué hacer y se lo manda a la sesión de revisión.
- El concesionario de la empresa del suceso, y nadie más, anula el vínculo con motivo. Queda auditado. No se borra: se ve anulado, con quién, cuándo y por qué.
- Un vínculo anulado no cuenta en `huboOperador`, en la estadística de convenios ni en las comunicaciones nuevas. Una estadística ya emitida se sigue pudiendo reproducir a su corte.
- Después se puede vincular el convenio correcto.
- Tests por ruta, atendidos con `crm_app`, vistos en rojo antes. OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde, y e2e si cambia una pantalla.

## Fuentes

- REQ-SUC-028; técnico 8.3.6.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- Decidida por la sesión de revisión en la PR #607, 2026-12-29, por delegación.
