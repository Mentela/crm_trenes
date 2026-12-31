---
id: T2-119
titulo: Acceso: condiciones y aptitud de los operadores y su material rodante
etapa: 2
modulo: modulos/acceso
estado: lista
depende: []
requisitos: [REQ-ACC-020, REQ-ACC-021]
requiere_humano: true
---

## Objetivo

Fiscalizar en forma continua las condiciones de cada operador y su material rodante. Es la primera parte de [T2-17](T2-17-acceso-fiscalizacion-y-verificacion.md), que sigue con las verificaciones previas a la marcha y la inmovilización.

## Criterio de aceptación

- Cada operador tiene las seis condiciones, más las acreditaciones que configure el concesionario, con evidencia, vencimiento y responsable. Avisa 30 días antes de cada vencimiento. Con una condición vencida o sin evidencia pasa a «no apto» y se publica `acceso.operador.aptitud`; volver a «apto» exige la evidencia nueva (test REQ-ACC-020).
- **La aptitud mira la fecha, no lo que dejó la tarea diaria:** vencida hoy es no apto hoy, aunque la tarea no haya corrido (test).
- El evento y el registro llevan desde qué día dejó de ser apto y, en otro campo, cuándo se detectó. Un período sin aptitud no se pierde si se renueva antes de que corra la tarea (tests).
- Cada unidad tiene habilitación con vencimiento, certificación técnica, equipos compatibles, tara y la última medición de rueda. Una formación con una unidad no habilitada, sin equipo compatible o con la rueda bajo el mínimo no puede declararse apta (test REQ-ACC-021).
- La compatibilidad se toma de `stc.terminal.compatibilidad` con esquema propio, documentado en `SPEC.md`. Mientras no llegue, se carga a mano con su evidencia. Una verificación con fecha futura no tapa las siguientes ni da por compatible al equipo antes de esa fecha (tests).
- **Separación de funciones:** el operador solo adjunta evidencia de lo suyo, y su empresa sale del usuario autenticado. Aceptar, revocar, habilitar una unidad, medir una rueda y cargar la compatibilidad a mano exigen el rol `concesionario`; un subcontratista y un operador reciben 403 (tests).
- **Los archivos con datos de personas** los baja el concesionario solo con el rol `datos_reservados` y un motivo, como en bienes, y cada descarga se audita. El operador baja lo que cargó su empresa; lo de otra contesta 404 (tests).
- Hay un tope de cargas por persona y por operador, con 429. No impide presentar la evidencia que reemplaza una vencida (test).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita y publica. Las tablas nuevas rechazan el DELETE y guardan su fecha de conservación. Los eventos quedan en `SPEC.md`.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL (test con dos operadores, atendido con `crm_app`).
- Pasa REQ-ACC-020 a `Estado: hecho` y deja REQ-ACC-021 en `Estado: en-curso`, con sus tests nombrándolos: el 021 lo pasa a `hecho` T2-56.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.6 y 7.2.7; técnico 5.6; anexo IV 5.2; Ley 25.326, art. 9; ADR 0009 y 0012

## Notas

- **Sensible, prioridad alta, antes de cargar papeles reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Creada al partir T2-17, que no entraba en una PR legible, como pidió la sesión de revisión, 2026-12-31.
