---
id: T1-296
titulo: Plan: seguimientos de la revisión de las PR #305 a #308 y tarea para el intermitente de la conciliación de fotos
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan lo que dejó la sesión de revisión del 2026-12-14 sobre las PR #305 (T1-295), #306 (T1-287), #307 (T1-217) y #308 (T1-293), y la causa raíz del test intermitente `REQ-BIE-005: dos corridas en paralelo…` de `modulos/bienes`. No toca código ni archivos de control.

## Criterio de aceptación

- [T1-297](T1-297-archivos-seguimientos-del-almacen-de-anclas.md) (`plataforma/archivos`, humana, depende de T1-287): los tres bajos de la #306 (paginación con marcadores que alternan, `NoSuchBucket` como error del almacén y el test del corte en marcha).
- [T1-298](T1-298-archivos-versiones-de-una-clave-del-almacen-comun.md) (`plataforma/archivos`, humana) y [T1-299](T1-299-bienes-la-conciliacion-de-pdf-del-acta-distingue-borrado-huella-distinta-y-subida-tardia.md) (`modulos/bienes`, humana, depende de T1-217 y T1-298): los tres hallazgos de la #307, que van a tarea y no a deuda por el efecto legal del acta (ADR 0017).
- [T1-300](T1-300-bienes-una-foto-ocupada-por-otra-corrida-no-queda-sin-conciliar.md) (`modulos/bienes`, humana, depende de T1-206): el intermitente de REQ-BIE-005, con su causa raíz (el defecto es del código; el test no se toca). Vuelve a la etapa porque puede frenar el CI.
- `plan/handoff-cierre.md`, sección e: la migración 0006 de `plataforma/auditoria` (#308) crea el índice sin `CONCURRENTLY` dentro de la transacción del migrador; para migraciones futuras sobre tablas grandes, el patrón de tablas particionadas o un `lock_timeout`.
- Después de integrar la #305 (merge de `desarrollo`): [T2-69](T2-69-stc-aviso-de-cambio-prueba-y-acceso.md) depende de T1-277, T1-287, T1-288 y T1-290 y recibe la huella por un puerto inyectado con `leerAnclajes()` (ADR 0021, punto 4); [T1-294](T1-294-bienes-la-verificacion-del-inventario-inicial-no-crece-sin-cota-ni-frena-la-carga-del-acta.md): un 429 no inserta fila, purga (o crecimiento acotado por la ventana) con su test, y la marca de rechazo auditado bajo el candado del tope con un solo registro de rechazo en el test concurrente.
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Mensajes de la sesión de revisión del 2026-12-14 sobre las PR #305, #306, #307 y #308; revisiones independientes de la #306, #307 y #308.
- Diagnóstico del intermitente (2026-12-14): reproducido con carga (1 foto perdida en 240 vueltas) y confirmado por un verificador independiente.

## Notas

- **Humana:** crea tareas de zonas marcadas y la PR lleva `requiere-humano`.
- Ids: T1-296 a T1-300. El siguiente libre es T1-301.
