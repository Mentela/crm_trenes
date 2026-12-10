---
id: T1-251
titulo: Plan: seguimientos de T1-175 y T1-170
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Cargar al plan los seguimientos de las revisiones del 2026-12-09 de la PR #248 (T1-175, constatación de la AC en el reclamo) y la PR #255 (T1-170, e2e de la tira de red). No toca código.

## Criterio de aceptación

- T1-252 (`modulos/bienes`, humana, depende de T1-175): el candado del reclamo va antes de subir el PDF de la constatación (y de la constancia de envío), con un test de concurrencia que sube un solo PDF y la auditoría del intento que falla después de subir.
- T1-253 (`modulos/bienes`, humana, depende de T1-175): la fecha del acta de constatación no es anterior a la del reclamo ni a la del Acta de TdP; 422 con tests.
- T1-254 (`apps/web`, automática, depende de T1-170): el e2e de la tira exige 24 × 24 px en el escritorio y 44 × 44 en el teléfono, leyendo los tokens `--red-tramo-minimo` y `--area-tactil`.
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisiones del 2026-12-09 de las PR #248 (T1-175, `origin/tarea/T1-175`, `9ec81b5`) y #255 (T1-170, integrada en `0348382`).
- Modelo para T1-252: T1-210 (PR #254), candado de sesión por línea y auditoría del intento rechazado.

## Notas

- Creada el 2026-12-09; `hecha` al integrarse.
- Ya cubierto, sin duplicar: ninguna tarea de `plan/tareas/` trata el orden del candado y la subida en el reclamo, la fecha del acta de constatación ni el tamaño de los tramos en el escritorio.
- T1-253: el pliego no tiene un artículo que fije la regla de la fecha; se infiere del contrato 9.6.7 y del anexo IV 7, y queda anotado en su Nota («Interpretación: validar con el asesor»).
- T1-252 y T1-253 son humanas (COMPLIANCE y escudo del 9.6.7, y dependen de T1-175, humana). T1-254 es automática.
- No toca código, archivos de control ni `docs/fuentes/`.
