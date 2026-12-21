---
id: T1-365
titulo: Bienes: la conciliación de PDFs del acta reconoce el tope de versiones por su código y no por el texto del mensaje
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-357]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Seguimiento de la PR #398 ([T1-357](T1-357-archivos-pasar-el-tope-de-versiones-de-versionesde-lanza-un-error-con-codigo-propio.md)), 2026-12-21. `modulos/bienes/src/aplicacion/conciliacionDePdfsDelActa.ts:178` reconoce el tope de versiones de `versionesDe` con una regex sobre el mensaje (`DEMASIADAS_VERSIONES`, usada en la línea 295). Si el texto del mensaje cambia, el motivo `demasiadas-versiones` pasa a `almacen` sin que ningún test lo note. T1-357 le dio al error un código propio: bienes tiene que usarlo.

## Criterio de aceptación

- `conciliacionDePdfsDelActa.ts` usa `esErrorDeVersionesExcedidas` de `@crm/archivos` (o compara `codigo === CODIGO_DE_VERSIONES_EXCEDIDAS`) y se borra la regex `DEMASIADAS_VERSIONES`. Si al tomarla los nombres exportados son otros, valen los que haya en `desarrollo`.
- Test `REQ-BIE-006` nuevo: un `versionesDe` doble que lanza el error con el código y un **mensaje distinto** da el motivo `demasiadas-versiones`; un error sin el código, con el mensaje viejo, da `almacen`.
- Ningún test existente cambia de título ni de assert. `pnpm verificar` en verde.

## Fuentes

- PR #398 ([T1-357](T1-357-archivos-pasar-el-tope-de-versiones-de-versionesde-lanza-un-error-con-codigo-propio.md)), Notas; ADR 0017 (la alerta de PDF borrado tiene efecto legal).

## Notas

- Creada el 2026-12-21 por [T1-364](T1-364-plan-seguimientos-de-la-384-la-391-la-398-y-el-hook-de-merge.md).
- **Humana:** cambia cómo se clasifica una alerta con efecto legal (ADR 0017), como T1-325 y T1-357.
- Puede ir junto con [T1-356](T1-356-bienes-la-verificacion-del-inventario-detecta-el-pdf-de-un-acta-o-una-comunicacion-ya-asentada-que-se-borro-y-se-volvio-a-subir.md) si se toma antes; si no, va sola.
