---
id: T1-472
titulo: Plan: seguimientos de las PR 467 a 480
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que pidió la sesión de revisión en las PR #467, #475, #476, #478, #480 y #482, sus decisiones, y las filas de la revisión final de las PR integradas desde la #467 hasta la #482, salvo la #480.

## Criterio de aceptación

- Existen las tareas T1-473 a T1-481, y T1-456 y T1-469 están ampliadas.
- `plan/revision-final.md` tiene las filas de las PR #467, #471, #472, #473, #474, #475, #476, #477, #478, #479, #481 y #482.
- `plan/handoff-cierre.md` y `plan/decisiones.md` tienen las seis decisiones. En el handoff, lo cumplido figura como cumplido y se suman cinco condiciones y cuatro deudas.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:**
  - [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md): Sucesos: prioridad alta: el valor anterior de un texto va a una tabla reservada.
  - [T1-474](T1-474-sucesos-la-causa-de-una-anulacion-a-la-vista-de-la-cnrt-y-otra-validacion-tras-un-rechazo.md): Sucesos: la causa de una anulación, a la vista de la CNRT, y otra validación tras un rechazo.
  - [T1-475](T1-475-red-ferroviaria-extender-un-segmento-con-una-suba-pide-el-acto.md): Red ferroviaria: extender un segmento con una suba pide el acto.
  - [T1-476](T1-476-bienes-prioridad-alta-otra-persona-confirma-el-congelamiento-del-inventario-inicial.md): Bienes: prioridad alta: otra persona confirma el congelamiento del inventario inicial.
  - [T1-477](T1-477-datos-de-prueba-prioridad-alta-congelar-el-inventario-inicial-con-dos-personas.md): Datos de prueba: prioridad alta: congelar el inventario inicial con dos personas.
  - [T1-478](T1-478-bienes-prioridad-alta-sacar-el-congelamiento-del-inventario-inicial-en-un-solo-paso.md): Bienes: prioridad alta: sacar el congelamiento del inventario inicial en un solo paso.
  - [T1-479](T1-479-base-prioridad-alta-la-exportacion-puede-reservar-una-parte-de-una-columna.md): Base: prioridad alta: la exportación puede reservar una parte de una columna.
  - [T1-480](T1-480-worker-prioridad-alta-la-exportacion-final-reserva-lo-que-cada-evento-declara-reservado.md): Worker: prioridad alta: la exportación final reserva lo que cada evento declara reservado.
  - [T1-481](T1-481-api-prioridad-alta-los-tests-del-acta-congelan-bienes-con-dos-personas.md): API: prioridad alta: los tests del acta congelan bienes con dos personas.
- **Tareas que cambian:** [T1-469](T1-469-worker-prioridad-alta-la-exportacion-final-sin-reservados-no-lleva-datos-del-personal.md) depende de T1-456, T1-473 y T1-480, cubre todos los textos libres de sucesos y evalúa las huellas de las exportaciones. [T1-456](T1-456-sucesos-reservar-los-datos-personales-del-plan-de-respuesta-y-de-dos-eventos.md) pasa a prioridad alta, depende de T1-471 y T1-473 y suma la auditoría del plan de respuesta y los eventos de simulacro y de recursos de auxilio. Ninguna cambia de módulo ni deja de pedir revisión.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** se cargan nueve tareas. T1-476 a T1-478 y T1-481 hacen que el inventario inicial de bienes lo confirme una segunda persona: hoy lo congela una sola, sin vuelta atrás. T1-473 saca de la auditoría el valor anterior de los textos que pueden nombrar a una persona y lo pasa a una tabla reservada; queda en el handoff como condición para cargar datos reales, igual que T1-479 y T1-480, que sacan de la exportación final lo que cada evento declara reservado. T1-474 le muestra a la CNRT la causa de una anulación y permite validar una vez más después de un rechazo. T1-475 cierra un caso en que la velocidad autorizada se extendía a km nuevos sin acto. Cambian dos tareas que ya estaban: T1-456 pasa a prioridad alta y saca también de la auditoría los textos del plan de respuesta, y T1-469 espera a T1-456, T1-473 y T1-480, busca todos los textos libres de sucesos en la exportación final y evalúa las huellas de las exportaciones anteriores. Se asientan seis decisiones de la sesión de revisión y se dan por cumplidas seis condiciones del handoff. No cambia código.
- **Por qué es sensible:** define qué datos personales quedan en un registro que no se puede corregir (Ley 25.326), qué ve la CNRT y qué falta antes de la primera toma de posesión.
- **Qué mirar:** ¿corresponde que el inventario inicial lo confirme una segunda persona? ¿Está de acuerdo con las otras cinco decisiones del 2026-12-25: que un acta de la red sin confirmar no frene a bienes, quién anula un envío a la CNRT, cuándo se da por fallida una exportación aprobada, qué textos siguen por ahora en la auditoría y que se conserven las huellas de lo entregado a una autoridad? ¿Aprueba cambiar REQ-SUC-006 para que el fundamento con que se descarta un hecho relevante quede en una tabla que no se puede cambiar, y la auditoría solo lo referencie? Mientras no se cambie, ese texto sigue en la auditoría y sale en la exportación final.
- **Si está mal:** se corrige el criterio de la tarea antes de tomarla, o se pide una que cambie lo decidido. Lo que ya se haya auditado con datos reales no se puede quitar.
