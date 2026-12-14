---
id: T1-279
titulo: Plan: seguimientos de la PR #291 (nota de T1-210 y deuda)
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Cargar en el plan los seguimientos que dejó la sesión de revisión sobre la PR #291 (T1-258, red ferroviaria):

- corregir la nota de la línea 49 de [T1-210](T1-210-red-ferroviaria-conformidad-de-bcyl-o-de-la-cnrt-a-una-correccion-del-informe-inicial.md), como pide el criterio «La nota de la línea 49 de T1-210» de [T1-258](T1-258-red-ferroviaria-la-carga-de-conformidades-no-espera-el-candado-y-el-intento-rechazado-no-se-pierde.md), que quedó hecha sin hacerlo (su alcance admitía solo el módulo y su propio archivo);
- en la sección e (Deuda técnica) de `plan/handoff-cierre.md`, un medio y un bajo que no son de seguridad, de datos personales ni de plazos o efectos legales (corte de alcance del 2026-12-10, `plan/decisiones.md`).

No toca código.

## Criterio de aceptación

- T1-210, Notas: el pendiente fuera del alcance ya no dice que falta la fila del plazo de la conformidad en «Pendientes de revisar»: dice que la PR #254 la agregó en `plan/decisiones.md`, sección «Aceptadas por delegación», y que lo pendiente es pasarle el almacén al plugin desde `apps/api` (T1-259) y las rutas HTTP del informe inicial. Una nota nueva resume lo que cambia T1-258 (PR #291): `pg_try_advisory_lock` con 409 `carga-en-curso`, la conexión raíz obligatoria y `falloDeLaAuditoria`.
- Sección e, dos filas con fecha 2026-12-12, PR de origen #291 enlazada a T1-258:
  - medio: `huellaDeLasCorrecciones` es O(n²) por `ids.includes` y no tiene el tope de 500 (`conformidades.ts:456-465` en la rama de T1-258); arreglo: `Set`, tope de 500 y test REQ-RED-023;
  - bajo: `apps/api/src/app.ts:92-93` solo registra `codigo` y `status` de un `ErrorDeDominio`, así que `falloDeLaAuditoria` no llega al log.
- `plan/decisiones.md` no cambia: no tiene sección de deuda (la deuda va solo en la sección e del handoff).
- `node herramientas/tareas.mjs`, `node herramientas/trazabilidad.mjs` y `pnpm lint` pasan.

## Fuentes

- Revisión de la PR #291 (T1-258), sesión del 2026-12-12: «plan/decisiones.md / handoff-cierre.md (e)».
- Verificado contra `origin/desarrollo` (`b7ccb14`): `apps/api/src/app.ts` (líneas 92 y 93, iguales en la rama de T1-258), `plan/decisiones.md` (fila del 2026-12-09 «Conformidad de BCyL o la CNRT cargada tarde…», línea 107, en «Aceptadas por delegación», líneas 43 a 124), `plan/tareas/T1-210-…md` (línea 49) y `plan/tareas/T1-259-…md`; y contra `origin/tarea/T1-258` (`89afb60`, PR #291): `modulos/red-ferroviaria/src/aplicacion/conformidades.ts` (`huellaDeLasCorrecciones`, líneas 443 a 470; el `forEach` en 456 a 465 y `ids.includes` en la 460; `falloDeLaAuditoria`, líneas 619 a 621), `src/dominio/inventarioDeInicio.ts` (`MAXIMO_DE_CORRECCIONES_POR_CONFORMIDAD = 500`, línea 758, aplicado en `validarConformidad`, líneas 816 y 817) y la tarea T1-258 (criterio y Notas).

## Notas

- Creada el 2026-12-12; `hecha` al integrarse. El id T1-279 estaba libre en `origin/desarrollo` y en las ramas `origin/tarea/*`.
- **Orden de integración:** esta PR se integra después de la #291 (T1-258). La nota nueva de T1-210 describe el comportamiento que trae la #291 (`pg_try_advisory_lock`, 409 `carga-en-curso`, `falloDeLaAuditoria`), y las filas de la sección e citan su rama: antes de integrarla, `desarrollo` todavía espera el candado con `pg_advisory_lock` y no tiene `falloDeLaAuditoria`.
- La corrección de la línea 49 no depende de la #291: la fila del plazo ya está en `plan/decisiones.md` de `origin/desarrollo`.
- El tope de 500 de la fila medio es el mismo que ya aplica `validarConformidad` a la carga; `huellaDeLasCorrecciones` (la consulta previa a firmar el acta) no lo aplica. Medio, pero no de seguridad: va a deuda por el corte de alcance.
- No toca código, archivos de control ni `docs/fuentes/`.
