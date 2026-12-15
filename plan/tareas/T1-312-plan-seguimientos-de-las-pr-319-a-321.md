---
id: T1-312
titulo: Plan: seguimientos de la revisión de las PR #319 a #321 (fecha del acta de constatación, anclaje contrastado y versiones de una clave)
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan lo que dejó la revisión independiente del 2026-12-15 sobre las PR #319 (T1-253, `993653a`), #320 (T1-291, `276ad33`) y #321 (T1-298, `7561256`), todavía abiertas (ítems m a p). No toca código ni archivos de control.

## Criterio de aceptación

- Tareas nuevas, agrupadas por módulo, con criterios verificables y tests con el requisito en el título:
  - [T1-313](T1-313-bienes-la-segunda-comprobacion-de-la-fecha-del-acta-con-la-fila-tomada-y-el-camino-sin-tdp-probados.md) (`modulos/bienes`, humana, depende de T1-253): test de la segunda comprobación de `faltaPorFechaAnterior` con la fila del reclamo tomada (se congela el inventario inicial o cambia el bien en paralelo, con barrera) y test HTTP del camino sin Acta de TdP; solo tests nuevos (n).
  - [T1-314](T1-314-auditoria-el-registro-de-la-verificacion-para-terceros-guarda-el-ultimo-anclaje-contrastado.md) (`plataforma/auditoria`, humana, `bloqueada`, depende de T1-291): si una persona decide auditarla, `comoSeAudita` guarda `ultimoAnclajeContrastado`, con los asserts existentes que cambian nombrados (o).
  - [T1-315](T1-315-archivos-versionesde-mide-la-lectura-de-retenciones-y-la-acota.md) (`plataforma/archivos`, humana, depende de T1-298): `versionesDe` mide primero (umbral propuesto: mediana de 250 ms con 10 versiones contra MinIO), suma un tope de versiones (propuesto: 100) que lanza sin truncar y, si pasa el umbral, lee las retenciones con a lo sumo 4 pedidos en vuelo respetando la señal (p).
- `plan/decisiones.md`, «Pendientes de revisar», y [`plan/handoff-cierre.md`](../handoff-cierre.md), sección a: una fila cada uno de la secuencia del último anclaje contrastado que no se audita, a decidir por una persona, con fecha 2026-12-15 (o); la enumeración de la sección a que dice qué filas vienen de «Pendientes de revisar» la suma.
- [`plan/handoff-cierre.md`](../handoff-cierre.md), sección c, «Almacén S3 y MinIO», fila «Política IAM»: `s3:ListBucketVersions` sobre el bucket de evidencias y `s3:GetObjectRetention` para el worker, que lista las versiones del acta con `versionesDe` (T1-298, T1-299) (m).
- `plan/handoff-cierre.md`, sección e: nada; todos los ítems van a tarea, a la sección a o a la c.
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisión independiente de las PR #319, #320 y #321 (2026-12-15), ítems m a p.
- Código leído en las ramas abiertas: `origin/tarea/T1-253` (`993653a`; `modulos/bienes/src/aplicacion/constatacionDelReclamo.ts`, `src/dominio/constatacion.ts` y sus tests), `origin/tarea/T1-291` (`276ad33`; `plataforma/auditoria/src/terceros.ts`, `terceros.test.ts` y `SPEC.md`) y `origin/tarea/T1-298` (`7561256`; `plataforma/archivos/src/almacen.ts`, `s3.ts`, `almacen.test.ts` y `SPEC.md`).

## Notas

- **Humana:** crea tareas de zonas marcadas (`plataforma/auditoria`, `plataforma/archivos`), carga una decisión pendiente de una persona y toca la sección c del handoff; la PR lleva `requiere-humano`.
- Todas las tareas nuevas son humanas: la de bienes toca la constatación con efecto legal (contrato 9.6.7, ADR 0017) y depende de T1-253, humana; las de plataforma son zonas marcadas y dependen de T1-291 y T1-298, humanas (ninguna automática depende de una humana, ADR 0012 §1). T1-314 además cambia asserts de tests existentes.
- **Ítem o:** no se decide acá. Va a «Pendientes de revisar» y a la sección a del handoff como pendiente de revisar (mientras tanto rige lo de T1-291: no se audita), igual que la fila de cuatro ojos. T1-314 queda `bloqueada` para que, si la decisión es auditarla, el cambio ya tenga criterio sin otra PR de plan.
- **Ítem m:** no es tarea: la política IAM es del despliegue (archivo de control). Se suma a la fila existente, como hizo [T1-282](T1-282-plan-seguimientos-de-la-revision-de-294-295-y-297.md) con `s3:GetObjectRetention`.
- Las tareas que corrigen o prueban código de las PR abiertas dependen de su tarea (T1-313 de T1-253, T1-314 de T1-291, T1-315 de T1-298): las citas van por símbolo y por título de test.
- En T1-315, el umbral de 250 ms, el tope de 100 versiones y que el tope lance en vez de truncar los propuso esta tarea (el ítem p solo fija medir primero y concurrencia acotada, p. ej. 4): quedan marcados en T1-315 como propuestas a confirmar por quien la tome o la integre.
- Ids: T1-312 a T1-315. El siguiente libre es T1-316.
