---
id: T1-371
titulo: Plan: seguimientos de la #391 y la #404, quién aprueba lo sensible y tareas de datos de prueba
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar los seguimientos de la #391, la #404 y la tanda 10, registrar los cambios de Lorenzo del 2026-12-22 y crear las tareas de datos de prueba.

## Criterio de aceptación

- Tareas nuevas: [T1-372](T1-372-bienes-la-verificacion-de-la-constatacion-del-reclamo-mira-el-historial-de-la-clave-de-cada-pdf.md), [T1-375](T1-375-datos-de-prueba-paquete-y-carga-de-la-red-y-los-sucesos.md) y [T1-376](T1-376-datos-de-prueba-bienes-ambiente-acceso-peaje-trafico-y-stc.md).
- T1-72 depende de T1-349, para que los dos cambios no se pisen. La nota de T1-318 describe los tests como quedaron.
- `plan/decisiones.md` registra quién decide y quién aprueba, y de dónde salen los datos.
- `plan/handoff-cierre.md`: la regla de la fecha del acta y los permisos de S3 que necesita la credencial de la API.
- `node herramientas/tareas.mjs` sin errores.

## Para la revisión final

- **Tema:** quién aprueba y decide en el proyecto
- **Prioridad:** media
- **Qué cambió:** la sesión de revisión resuelve las dudas del dominio con cita y aprueba las PR sensibles, incluida la migración de datos reales. Lorenzo conserva los archivos de control, `master`, las credenciales y producción.
- **Por qué es sensible:** define quién responde por las reglas con efecto legal.
- **Qué mirar:** si las decisiones de `plan/decisiones.md` tienen su cita y si estás de acuerdo con ese reparto antes de pasar a producción.
- **Si está mal:** se cambia la regla en `docs/automatizacion.md` y se revisan las decisiones tomadas desde el 2026-12-22.
