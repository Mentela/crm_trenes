---
id: T1-80
titulo: Acceso: procedimiento de solicitud y convenio modelo versionados, silencio de 15 días hábiles y convenios a ajustar
etapa: 1
modulo: modulos/acceso
estado: lista
depende: [T1-59]
requisitos: [REQ-ACC-002, REQ-ACC-003, REQ-ACC-005]
requiere_humano: true
---

## Objetivo

Versionar el procedimiento de solicitud de acceso y el convenio modelo con su presentación ante la AR y el silencio de 15 DH, y marcar los convenios que hay que ajustar. Son textos con efecto legal: los aprueba una persona.

## Criterio de aceptación

- El procedimiento tiene versiones (borrador, presentado, aprobado, reemplazado) con constancia de presentación y acto de aprobación; a lo sumo una aprobada vigente; cada solicitud guarda la versión con la que se tramitó; la lista de pendientes de la transición lo muestra hasta su presentación y, desde la TdP sin ella, la exposición de 1.000 UP por día.
- Presentar una versión del modelo abre un reloj de 15 DH; vencido sin respuesta, queda «utilizable por silencio» con la fecha.
- Un convenio firmado con una versión no aprobada queda «a ajustar» cuando se aprueba otra, y sale listado con la diferencia hasta registrar la adenda; el convenio solo se registra con una versión del modelo existente.
- Pasa REQ-ACC-002 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-003 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-005 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-59), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 5.2.1 inc. 5, 7.2.3.1 y 7.2.3.2; técnico 2.1.1.8, 5.4.1 y 5.4.2.3; anexo IV 5.5

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
