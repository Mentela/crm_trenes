---
id: T1-146
titulo: Plan: ADR 0016 aceptado, módulo de exportación y tareas desbloqueadas
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Registrar la decisión de Lorenzo sobre el ADR 0016 (opción A: módulo nuevo `modulos/exportacion`) y cargar sus tareas, para desbloquear T1-126 y T1-61.

## Criterio de aceptación

- El ADR 0016 pasa a `Aceptada (opción A)`, con la sección Decisión y las tareas que la implementan.
- Tareas nuevas, encadenadas y del mismo módulo: T1-147 (esqueleto, tabla del pedido, controles de la base y contrato del evento), T1-148 (pedir, aprobar, rechazar y consultar) y T1-149 (avance del pedido por el trabajo y descarga).
- T1-126 y T1-61 dependen de T1-149 y vuelven a `lista`; T1-126 suma el suscriptor del evento, el vencimiento del trabajo y la carpeta temporal; T1-61 solo monta el plugin del módulo.
- El formato de `credenciales` es el mismo en T1-126 y T1-127.
- `plan/decisiones.md` registra el ADR 0016 y suma los pendientes del vencimiento del trabajo y de `DATABASE_URL_EXPORTACION`.
- `node herramientas/tareas.mjs` y `pnpm trazabilidad` pasan.

## Fuentes

- [ADR 0016](../../docs/adr/0016-pedido-de-exportacion-completa-paquete-y-contrato.md); [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); revisión de la PR #143.

## Notas

- Creada por la sesión del orquestador el 2026-11-30. La decisión la comunicó la sesión de revisión de parte de Lorenzo; queda firme al integrar esta PR.
- Se dividió el módulo en tres tareas para que cada PR sea revisable: la base y el contrato primero (lo que más cuesta cambiar después), los casos de uso de las personas después, y lo que usa el worker al final.
- `credenciales` quedó en el formato de `reservados.columnas`: `tabla.columna` del esquema que se exporta (`exportarEsquemaCompleto` exporta un esquema por llamada). T1-126 pasaba `eventos.suscripciones.secreto` con el esquema adelante; ahora pasa `suscripciones.secreto` al exportar el esquema `eventos`.
