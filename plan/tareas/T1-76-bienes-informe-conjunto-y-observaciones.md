---
id: T1-76
titulo: Bienes: cierre del informe conjunto y observaciones y discrepancias en una sola oportunidad
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-45, T1-88]
requisitos: [REQ-BIE-003, REQ-BIE-005]
requiere_humano: true
---

## Objetivo

Cerrar el informe conjunto de existencia y estado ante el Concedente y registrar las observaciones, que caducan al cerrarlo. Hace caducar un derecho: lo aprueba una persona.

## Criterio de aceptación

- El informe no se cierra con bienes «no relevados».
- La identidad de los ocupantes (contrato 6.1.2) entra al informe solo por la función de T1-88, con el rol `datos_reservados` y auditada; sin el rol, el informe no se genera.
- Una observación se guarda por bien con texto, fotos (huella, autor y hora de captura) y el dato del anexo que contradice; el bien queda «en discrepancia».
- Cerrado el informe inicial, una observación nueva de estado sobre un bien transferido se rechaza.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el informe o la observación (a través de su bien) y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar el informe o la observación (a través de su bien).
- Pasa REQ-BIE-003 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-44), con al menos un test que lo nombra en el título.
- Pasa REQ-BIE-005 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BIE.md](../requisitos/BIE.md)
- Contrato 6.1.3, 6.1.5, 6.3.5 y 5.2.7; circular 5, consulta 63; PBCG 4.2.1.8 y 4.2.1.9

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
- Ajustada por la tercera revisión de la PR #40 (sesión principal): la identidad de los ocupantes entra por T1-88.
