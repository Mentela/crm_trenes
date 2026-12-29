---
id: T1-405
titulo: Sucesos: un convenio de pasajeros cuenta como operador en la investigación y en el cierre
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-384]
requisitos: [REQ-SUC-012, REQ-SUC-028]
requiere_humano: true
---

## Objetivo

Si hubo un operador lo dice solo el expediente (`con_operador`). Un suceso vinculado a un convenio de pasajeros, con el expediente «sin operador», puede concluir su investigación y cerrarse sin informe conjunto.

## Criterio de aceptación

- Hay operador si lo dice el expediente **o** si el suceso está vinculado a un convenio de pasajeros. Una sola función lo decide y la usan la situación de la investigación y la regla de cierre.
- Un suceso con vínculo y expediente «sin operador» no concluye ni se cierra sin el informe conjunto. Un test por regla.
- Los sucesos ya cerrados no se reabren. La PR dice qué muestran.
- El tablero y el filtro dan lo mismo que el detalle. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- PETG 8.3.6; contrato 7.6.4; REQ-SUC-012 y REQ-SUC-028 ([plan/requisitos/SUC.md](../requisitos/SUC.md)).

## Notas

- **Sensible:** cambia cuándo se puede cerrar un suceso. Lo decidió la sesión de revisión en la PR #425, 2026-12-24.

### Lo hecho

- `huboOperador` (`src/dominio/operador.ts`) decide si hubo un operador: lo dice el expediente o el suceso está vinculado a un convenio de pasajeros. La usan lo que exige el expediente (`requisitosDelExpediente`, que mira el cierre) y la situación de la investigación (`investigacionDelSuceso`). El detalle, el listado, el tablero y el filtro leen el vínculo en la misma consulta, sin una por suceso.
- El cierre de un suceso vinculado, con el expediente «sin operador», responde 422 y nombra lo que falta: «vinculado a un convenio de pasajeros». Pide el informe conjunto final y también el acta conjunta, igual que con operador (SO-001 IV.4.5).
- El dato `conOperador` del expediente, su auditoría y sus eventos no cambian: siguen diciendo lo que se registró. No hay migración ni cambios de pantalla.
- **Los sucesos ya cerrados no se reabren.** Siguen en «Cerrado», sin ningún cambio guardado. El que tiene convenio y no tiene el informe conjunto firmado y presentado a la CNRT pasa a mostrar la investigación «En curso» en vez de «Concluida», en el detalle, el listado y el filtro (el tablero no lista cerrados). Hay un test.

### Lo que decidí donde el criterio no lo dice

- **La presentación del expediente también cambia.** Un suceso vinculado no presenta el expediente «sin operador»: pide el acta conjunta. Lo presentado no cambia (técnico 8.3.2 y 8.3.3), y sin la empresa operadora registrada nadie puede firmar por el operador. Si se dejara presentar, el suceso no se podría cerrar nunca. La salida es registrar el operador y su empresa en el expediente antes de presentarlo, y hay un test con el recorrido entero.
- Un test cambió porque la tarea lo pide. En `src/http/situacionDeInvestigacion.test.ts`, «REQ-SUC-012: si hubo operador lo dice el expediente, como en el cierre: el vínculo con un convenio no lo cambia» exigía `concluida` después de vincular; ahora se llama «vinculado a un convenio de pasajeros, con el expediente «sin operador» no concluye sin el informe conjunto; el filtro dice lo mismo» y exige `en_curso`, y además compara el filtro.

### Lo que falta

- **Sin salida:** si el expediente ya se presentó «sin operador» y el suceso tiene convenio, o se lo vincula después, hoy no hay forma de cerrarlo. La base no deja cambiar un expediente presentado, y sin empresa operadora el operador no puede firmar. Lo puede provocar cualquiera que pueda vincular, también un subcontratista del ramal, que no puede presentar el expediente, y la respuesta no lo avisa. Pasa también con un convenio mal elegido o puesto en el suceso equivocado, porque un vínculo no se puede anular. En `desarrollo` esos sucesos se cerraban.
  - **Decidido por la sesión de revisión en la PR #607, 2026-12-29, por delegación:** esta tarea se integra igual, porque hoy no hay datos reales, y no se rechaza el vínculo, porque el convenio es un hecho (REQ-SUC-028). Lo resuelven dos tareas que se cargan en el plan que sigue, **antes de cargar datos reales**: registrar la empresa operadora después de presentar, y anular un vínculo cargado por error.
- **El plazo de la presentación:** si el operador no firma el acta conjunta, el expediente no se puede presentar y su plazo de 5 días hábiles puede vencer. Ya pasa hoy con cualquier suceso «con operador». La sesión de revisión aceptó que la regla alcance también al vinculado, y pidió otra tarea, también antes de cargar datos reales: presentar con la constancia de que la firma se requirió y no se obtuvo (SO-PE-001 V.5 y V.3.8).
- La derivación de avisos (`src/aplicacion/avisos.ts`) sigue mirando solo el expediente para avisar al operador, como antes. No es parte de esta tarea: va con la de registrar la empresa operadora.
- Presentar el informe conjunto a la CNRT es de T1-74: hasta entonces, un suceso vinculado tampoco llega a «Concluida» desde el sistema.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** Un suceso vinculado a un convenio de pasajeros cuenta como suceso con operador, aunque el expediente diga que no lo hubo. No se presenta el expediente sin el acta conjunta, no se cierra el suceso sin el acta y el informe conjunto, y la investigación no figura concluida sin ese informe firmado y presentado. Los ya cerrados siguen cerrados, pero los que no tienen el informe pasan a mostrar la investigación en curso.
- **Por qué es sensible:** Cambia cuándo se puede presentar un expediente, que tiene un plazo de 5 días hábiles, y cuándo se puede cerrar un suceso (técnico 8.3.2, 8.3.3 y 8.3.6; contrato 7.6.4). La CNRT lee la situación de la investigación.
- **Qué mirar:** ¿Está bien frenar también la presentación, y no solo el cierre? Si el expediente ya se presentó «sin operador» y después alguien vincula un convenio, aunque sea un subcontratista o por error, ese suceso no se puede cerrar. Se resuelve antes de cargar datos reales con dos tareas: registrar la empresa operadora después de presentar y anular un vínculo equivocado. ¿Están hechas las dos?
- **Si está mal:** Un suceso sin operador quedaría sin poder presentarse ni cerrarse, y el expediente podría vencer. Se corrige en una función, sin tocar datos guardados. El vínculo con el convenio todavía no se puede anular.
