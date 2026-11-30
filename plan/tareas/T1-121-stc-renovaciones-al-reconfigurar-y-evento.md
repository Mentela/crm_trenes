---
id: T1-121
titulo: STC: renovaciones al reconfigurar la línea, evento al corregir la línea y triggers del simulador sin carrera
etapa: 1
modulo: modulos/stc
estado: lista
depende: [T1-93]
requisitos: [REQ-STC-002]
requiere_humano: true
---

## Objetivo

Seguimientos de la revisión de la PR #137 (T1-93). Toca el STC, así que la integra una persona. Va antes que T1-84, que depende de ella.

## Criterio de aceptación

- Hay un comportamiento definido para las renovaciones de licencia cuando cambia la configuración de la línea: se heredan o se piden de nuevo. Lo decide el pliego si lo dice; si no, se elige la opción más conservadora y se anota en `plan/decisiones.md` como pendiente. El arranque no informa «instrumento vencido» si la renovación está cargada. Test REQ-STC-002.
- Al corregir la línea de un sistema, se publica `stc.renovacion-actualizada` por cada renovación que se mueve.
- Los triggers que impiden que el simulador tenga renovaciones (contrato 7.7.2) toman el bloqueo necesario para que dos transacciones concurrentes no los salteen. Test con dos transacciones a la vez.

## Fuentes

- Revisión de la PR #137 (sesión de revisión, 2026-11-30); contrato 7.7.2.

## Notas

- Creada por T1-119 (2026-11-30).
- Deja REQ-STC-002 en `en-curso`; lo pasa a `hecho` T1-85, que la tiene como ancestro por T1-84 (revisión de la #141).
