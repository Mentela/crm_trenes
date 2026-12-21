---
id: T1-364
titulo: Plan: seguimientos de la #384, la #391 y la #398, y el hook de pre-commit que traba los merges de desarrollo
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan lo que dejaron las revisiones del 2026-12-21 de la #384 (T1-172), la #391 (T1-327) y la #398 (T1-357), y el bloqueo de la #234 (T1-208) por el hook de pre-commit.

## Criterio de aceptación

- [`plan/handoff-cierre.md`](../handoff-cierre.md):
  - sección c, una subsección «Hooks de pre-commit»: `tests-que-no-se-aflojan` compara contra `HEAD` al cerrar un merge y traba el de `desarrollo` en la #234;
  - sección e, los cuatro bajos de la #384 (incluida la cabecera de la migración 0029, que no se edita), los seis de la #391 y el de la #399; la fila de `conciliacionDeFotos.ts:286-305` dice que la resuelve la #402 (T1-300), y el recordatorio de T1-358 queda resuelto.
- [T1-365](T1-365-bienes-la-conciliacion-de-pdfs-reconoce-el-tope-de-versiones-por-su-codigo.md) nueva (`modulos/bienes`, humana, lista, depende de T1-357): la conciliación reconoce el tope de versiones por su código.
- [T1-366](T1-366-web-e2e-la-api-falsa-atiende-la-verificacion-del-alta-propia.md) nueva (`apps/web`, automática, lista, depende de T1-327): la API falsa de los e2e atiende la verificación del alta propia.
- [T1-358](T1-358-sucesos-un-envio-retroactivo-a-validar-lo-aprueba-o-rechaza-otro-usuario-con-cargo-validador.md) pasa de `bloqueada` a `lista`: la #384 se integró.
- `node herramientas/tareas.mjs` sin errores.

## Fuentes

- Revisiones de la sesión de revisión de la #384 (d6d585f y 5375daf), la #391 (e6f5124 y 61250ad) y la tanda 7 (#398 a #400), 2026-12-21.

## Notas

- La #384 se integró el 2026-12-21 mientras esta PR estaba abierta: T1-358 pasa a `lista` acá.
