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

- El procedimiento tiene versiones (borrador, presentado, aprobado, reemplazado) con constancia de presentación y acto de aprobación; a lo sumo una aprobada vigente; cada solicitud guarda la versión con la que se tramitó; **Separación de funciones:** crear, presentar o aprobar una versión del procedimiento o del convenio modelo exige, en el caso de uso, el rol `concesionario` en `usuario.roles`; un operador o un subcontratista recibe 403 (test). El procedimiento y el modelo son únicos de la concesión, no por operador. Cualquier operador autenticado lee solo la versión aprobada vigente (o utilizable por silencio) de cada uno; los borradores y las presentadas solo los lee el concesionario (test: un operador lee la aprobada y recibe 404 en un borrador). la lista de pendientes de la transición lo muestra hasta su presentación y, desde la TdP sin ella, la exposición de 1.000 UP por día.
- Presentar una versión del modelo abre un reloj de 15 DH; vencido sin respuesta, queda «utilizable por silencio» con la fecha.
- Un convenio firmado con una versión no aprobada queda «a ajustar» cuando se aprueba otra, y sale listado con la diferencia hasta registrar la adenda; el convenio solo se registra con una versión del modelo existente.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan la versión del procedimiento o del modelo y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar la versión del procedimiento o del modelo.
- Pasa REQ-ACC-002 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-003 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-ACC-005 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-59), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 5.2.1 inc. 5, 7.2.3.1 y 7.2.3.2; técnico 2.1.1.8, 5.4.1 y 5.4.2.3; anexo IV 5.5

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
- Ajustada por la tercera revisión de la PR #40 (sesión principal): separación de funciones (hallazgo: un operador podía crear y aprobar su propia versión del procedimiento).
- Ajustada por la cuarta revisión de la PR #40 (sesión principal): el operador lee la versión aprobada vigente y no los borradores.
