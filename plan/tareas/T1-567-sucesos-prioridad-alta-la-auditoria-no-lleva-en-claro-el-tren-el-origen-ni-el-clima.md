---
id: T1-567
titulo: Sucesos: prioridad alta: la auditoría no lleva en claro el tren, el origen ni el clima
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-496]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

El tren, la locomotora, el origen, el destino, el clima y los vagones de un suceso se escriben a mano y pueden nombrar a una persona. Desde [T1-496](T1-496-sucesos-prioridad-alta-el-expediente-dice-que-cambio-desde-que-se-informo-el-suceso.md) el valor anterior y el nuevo van a columnas reservadas, pero la auditoría sigue llevando los dos en claro, no se puede corregir y sale entera en la exportación final. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Los seis campos (`tren`, `locomotora`, `origen`, `destino`, `clima` y `magnitud.vagones`) se suman a lo que sucesos reserva en la auditoría (`RESERVADOS_EN_LA_AUDITORIA.suceso`, `textosEnLaAuditoria.ts`).
- El registro de un cambio dice qué campo cambió y el id de su fila en `cambios_del_suceso`, donde están los dos valores.
- En el alta queda «[reservado]». El valor vigente está en el suceso y el anterior aparece con la primera corrección: un test lo muestra.
- Se revisan los eventos y el outbox por los mismos seis campos. La nota dice cuáles los llevan, a quién llegan y qué se hizo.
- Test que busca cada valor en la auditoría entera, después del alta y de cada caso de uso que escribe el suceso.
- Los asserts existentes no se aflojan. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; técnico 9.2.6; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #572, 2026-12-28, por delegación.
