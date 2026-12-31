---
id: T1-628
titulo: Plan: el expediente se presenta con la firma del operador pedida y pendiente
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Asentar la decisión de Lorenzo del 2026-12-30: si el operador no firma el acta conjunta, el concesionario puede presentar el expediente en término con la constancia de que le pidió la firma.

## Criterio de aceptación

- REQ-SUC-011 dice cuándo se puede presentar así y cuándo no, cita SO-PE-001 V.3.8 y pasa de `hecho` a `en-curso`. La obligación, la multa y REQ-SUC-012 no cambian.
- [T1-600](T1-600-sucesos-prioridad-alta-presentar-el-expediente-con-la-firma-del-operador-requerida-y-no-obtenida.md) pasa de `bloqueada` a `lista`, con la decisión y su fecha.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs` no dan errores.

## Notas

- La integra Lorenzo: cambia el texto de un requisito.
- La respuesta la recibió la sesión de revisión, en su conversación con Lorenzo, y la pasó por mensaje.
- Las citas están en `docs/fuentes/hallazgos/06_PETG_p061-158.md`: SO-PE-001 V.3.8 en la fila 06-210 (p. 144) y V.5 en la fila 06-213 (p. 145-146). El cuerpo de la PR dice que V.3.8 no está en las fuentes: es un error, vale esta nota.
- El id sigue a los que ya usan las PR #617, #618 y #619.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** el requisito REQ-SUC-011 admite presentar el expediente sin la firma del operador, si está la del concesionario y la constancia de que se le pidió. Cambia también una tarea que ya existía. T1-600: bloqueada → lista. No cambia código.
- **Por qué es sensible:** el expediente se envía a Seguridad Operacional en 5 días hábiles (SO-PE-001 V.3.8) con un acta que todavía no firmaron las dos partes, y esa acta es la que se presenta a la Autoridad de Control (SO-001 IV.4.5).
- **Qué mirar:** ¿confirmó el asesor que alcanza la constancia del pedido para presentar en término? ¿El cierre sigue exigiendo las dos firmas?
- **Si está mal:** otra PR vuelve al criterio anterior. Mientras no esté T1-600, el sistema sigue pidiendo las dos firmas.
