---
id: T1-370
titulo: Plan: seguimientos de la #391, la #402 y la #404
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan lo que dejaron la revisión de la #391 (T1-327, 4f7a119), la integración de la #402 (T1-300) y la revisión de la #404 (T1-318), todas del 2026-12-21.

## Criterio de aceptación

- [T1-368](T1-368-sucesos-un-trigger-pone-actualizado-en-en-cada-cambio-de-las-personas-del-suceso.md) nueva:
  - módulo `modulos/sucesos`, humana por datos personales (Ley 25.326, arts. 4, 5 y 9), `lista`, depende de T1-327;
  - un trigger en una migración nueva (hoy la 0030) pone `actualizado_en = now()` en cada `UPDATE` de `sucesos.personas_del_suceso`, así la exclusión de `personaIgual` no depende de cada vía de edición;
  - test `REQ-SUC-001` de un `UPDATE` directo que no toca `actualizado_en`.
- [T1-369](T1-369-bienes-el-congelamiento-del-inventario-inicial-marca-las-constataciones-anteriores-a-la-tdp.md) nueva:
  - módulo `modulos/bienes`, humana por efecto legal (contrato 9.6.7 y 5.4.2, ADR 0017), `lista`, depende de T1-318;
  - el congelamiento del inventario inicial no se rechaza: marca «anterior a la TdP», sin escudo y para revisión, las constataciones ya adjuntas con fecha anterior a la TdP que pasa a regir, con la marca auditada y listada en la respuesta;
  - absorbe el candado de la segunda lectura de `limitesDe`.
- [`plan/decisiones.md`](../decisiones.md), «Aceptadas por delegación»: fila del 2026-12-21 «Constatación adjunta antes del congelamiento con fecha anterior a la TdP». Alternativas descartadas: rechazar con 422 o ignorarlo. Validar con el asesor.
- [`plan/handoff-cierre.md`](../handoff-cierre.md):
  - **sección a:** la misma decisión;
  - **sección b, «Firma, actas y escudo del 9.6.7»:** una fila para el costo del caso 2 de T1-318 (la #404 lo anotó en `decisiones.md` y en T1-318, pero no en la sección b) y otra para la marca de T1-369, junto a la de T1-253;
  - **sección e, #402 integrada:** las dos filas de la #402 que decían «rama `tarea/T1-300`» pasan a «en `desarrollo`, #402 integrada», y la de `conciliacionDeFotos.ts:286-305` pasa de «Lo resuelve la #402, abierta» a «Resuelto (2026-12-21, la #402 está en `desarrollo`)»;
  - **sección e, dos bajos de la #391:** `CAMPO_DEL_ALTA` toma `campo: "alta"` como rechazo definitivo; mensaje del tope del km y topes de víctimas inalcanzables en `modelo.ts`;
  - **sección e, un bajo de la #404:** el test del caso 2 del describe «rige la más tardía…» depende del orden.
- `node herramientas/tareas.mjs` sin errores.

## Fuentes

- Revisión de la PR #391 (T1-327, 4f7a119) por la sesión de revisión, 2026-12-21.
- Revisión de la PR #404 (T1-318), con el hallazgo preexistente del revisor de seguridad y la decisión por delegación de la sesión de revisión, 2026-12-21.
- Integración de la #402 (T1-300) en `desarrollo` (1464d9f).

## Notas

- La fila del candado de la segunda lectura (`limitesDe`) la agrega la #404 en la sección e de su rama (`origin/tarea/T1-318:plan/handoff-cierre.md`): no se duplica acá. La absorbe [T1-369](T1-369-bienes-el-congelamiento-del-inventario-inicial-marca-las-constataciones-anteriores-a-la-tdp.md). Cuando la #404 se integre, la próxima PR de plan la marca «la absorbe T1-369».
- La decisión de la #404 («Límite de la fecha del acta de constatación», fila del 2026-12-21 en `decisiones.md` de su rama) no tiene fila en la sección a de `handoff-cierre.md`. Cuando la #404 se integre, la próxima PR de plan la suma.
- La fila de esta PR en `decisiones.md` y la de la #404 van al final de la misma tabla: si las dos ramas chocan ahí, se conservan las dos.
- Los números de línea de la #391 y la #404 son de sus ramas (`origin/tarea/T1-327` y `origin/tarea/T1-318`).
