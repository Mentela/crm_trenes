---
id: T1-597
titulo: Plan: salidas del cierre con operador y tope de descargas
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar las cuatro tareas que pidió la revisión de las PR #604 y #607 y anotar en la revisión final lo integrado después de la #603.

## Criterio de aceptación

- `plan/revision-final.md` tiene las filas de las PR #605 y #606, sin tocar las que ya estaban.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Bloqueada, la decide Lorenzo:** [T1-600](T1-600-sucesos-prioridad-alta-presentar-el-expediente-con-la-firma-del-operador-requerida-y-no-obtenida.md) (sucesos). Contradice el criterio de REQ-SUC-011, que no deja presentar el expediente con una sola firma. La respuesta hace falta antes de cargar datos reales.
- **Antes de cargar datos reales:** [T1-598](T1-598-sucesos-prioridad-alta-registrar-la-empresa-operadora-despues-de-presentar-el-expediente.md) y [T1-599](T1-599-sucesos-prioridad-alta-anular-un-vinculo-con-un-convenio-cargado-por-error.md) (sucesos). Van de a una y después de T1-553, T1-555 y T1-554.
- **Antes de darle acceso a la CNRT con datos reales, y a más tardar de la primera toma de posesión:** [T1-601](T1-601-bienes-tope-de-descargas-de-los-pdf-por-usuario-y-documento.md) (bienes).
- `plan/handoff-cierre.md` y `plan/decisiones.md` siguen esperando a la PR #587, como dice [T1-578](T1-578-plan-seguimientos-de-las-pr-584-a-591.md): estas condiciones todavía no están en la lista del handoff.
- Las PR #579, #582, #589, #596, #597, #601, #604 y #607 no estaban integradas al escribir esta: sus filas van en el plan que siga.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** media
- **Qué cambió:** se suman cuatro tareas. Tres son de sucesos con un operador: T1-598 permite registrar la empresa operadora después de presentar el expediente, T1-599 permite anular un convenio vinculado por error y T1-600, bloqueada, permitiría presentar el expediente dentro del plazo cuando el operador no firma, y espera una decisión porque cambia un requisito. T1-601 pone un límite a las descargas de los PDF de las actas. No cambia código.
- **Por qué es sensible:** sin las tres primeras, un suceso puede quedar sin forma de cerrarse, o su expediente vencer porque otro no firma (técnico 8.3.2, 8.3.3 y 8.3.6; SO-PE-001 V.5).
- **Qué mirar:** ¿están hechas T1-598 y T1-599 antes de cargar datos reales, y el límite de descargas antes de que la CNRT entre al sistema? ¿Se decidió si alcanza la constancia de que se le pidió la firma al operador para presentar sin ella (T1-600)? «Interpretación: validar con el asesor».
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
