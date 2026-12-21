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
  - el trigger también cubre `INSERT`: `before insert` fuerza `actualizado_en = registrado_en`, con `registrado_en := now()` para que un `INSERT` posterior con los dos valores explícitos no pase por la fila del alta (revisión de la #405);
  - tests `REQ-SUC-001` de un `UPDATE` directo que no toca `actualizado_en` y de un `INSERT` con los dos valores explícitos.
  - el alta y su persona comparten el `now()` de la transacción; test `REQ-SUC-001` con un reloj inyectado distinto de `now()` en el que el reintento igual encuentra el alta.
- [T1-369](T1-369-bienes-el-congelamiento-del-inventario-inicial-marca-las-constataciones-anteriores-a-la-tdp.md) nueva:
  - módulo `modulos/bienes`, humana por efecto legal (contrato 9.6.7 y 5.4.2, ADR 0017), `lista`, depende de T1-318;
  - el congelamiento del inventario inicial no se rechaza: marca «anterior a la TdP», sin escudo y para revisión, las constataciones ya adjuntas con fecha anterior a la TdP que pasa a regir, con la marca auditada y listada en la respuesta;
  - absorbe el candado de la segunda lectura de `limitesDe`;
  - ajustes de la revisión de la #405: la respuesta del congelamiento lista solo las marcadas legibles por el usuario (`alcanceDeLectura`, como la lectura de reclamos) más el total, y la auditoría guarda la lista completa; la marca cubre también el bien del contenido sin línea de base previa con un reclamo de otra línea (candado por empresa y búsqueda ampliada, con test de barrera); un evento de outbox por marca con la calificación nueva, en la misma transacción.
- [`plan/decisiones.md`](../decisiones.md), «Aceptadas por delegación»: fila del 2026-12-21 «Constatación adjunta antes del congelamiento con fecha anterior a la TdP». Alternativas descartadas: rechazar con 422 o ignorarlo. Validar con el asesor. La respuesta del congelamiento: solo las legibles por el usuario + total; la auditoría guarda la lista completa.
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
- Los ajustes de T1-368 y T1-369 marcados «revisión de la #405» los pidió la sesión de revisión sobre esta PR (db5494b), 2026-12-21, por delegación.
- Los números de línea de la #391 y la #404 son de sus ramas (`origin/tarea/T1-327` y `origin/tarea/T1-318`).
