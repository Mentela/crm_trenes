---
id: T1-75
titulo: Sucesos: exportación del expediente para una autoridad y del módulo completo con huellas
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-37, T1-38, T1-39, T1-40, T1-56, T1-86]
requisitos: [REQ-SUC-016, REQ-SUC-017]
requiere_humano: true
---

## Objetivo

Exportar el expediente de un suceso para la JST u otra autoridad y todo el módulo en formato abierto (con `@crm/db`, T1-56). Entrega datos personales reservados a una autoridad: la aprueba una persona.

## Criterio de aceptación

- La exportación de un expediente incluye documentos, evidencias con huella, comunicaciones e historial de auditoría; incluye datos reservados solo si quien la pide tiene el rol `datos_reservados` (T1-86, con `tieneRol`) y registra la autoridad y el motivo, y queda auditada; test: sin el rol, 403 aunque registre motivo. El historial de auditoría que se exporta no contiene valores reservados (la auditoría de lo reservado guarda solo el id o una huella HMAC que no se exporta).
- La exportación completa del módulo incluye sucesos, expedientes, evidencias y registros emitidos con huellas verificables.
- La exportación de un expediente carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de armarla; la del módulo filtra por el alcance de quien la pide (`filtroDeAlcance` en SQL) y no incluye datos reservados (opción por omisión de T1-56). Test con datos de dos empresas y dos ramales: un usuario de una no recibe nada de la otra ni del otro ramal, **tampoco en las tablas hijas** (filtradas por su camino hasta la tabla raíz, con el filtro obligatorio de T1-56, armado con `condicionDeAlcance`).
- Pasa REQ-SUC-016 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-21, T1-23), con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-017 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- Técnico 8.4.1.1 y 8.4.2; contrato 7.6.4.2 y 7.6.5.2; Ley 25.326

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): filtro por alcance también en las tablas hijas.
- Ajustada por la tercera revisión de la PR #40 (sesión principal): datos reservados solo con el rol de T1-86 y sin valores reservados en el historial.
- Ajustada por la cuarta revisión de la PR #40 (sesión principal): el historial exportado no lleva huellas reversibles de lo reservado.
- Ajustada por la cuarta revisión de la PR #40 (sesión principal): usa `condicionDeAlcance` de T1-56.
- Nota de T1-186 (2026-12-01, revisión de la PR #199, por delegación): el historial de auditoría no sale de esta tarea; lo agregan T1-187 (`historialDeRecursos` en `@crm/auditoria`) y T1-188, sin SQL sobre `auditoria.registro` desde `modulos/sucesos` (CLAUDE.md). REQ-SUC-017 queda `en-curso` con esta tarea y pasa a `hecho` solo con T1-188. Los puntos 2 a 4 de la revisión (evidencias, `manifiesto.json`, textos libres; `plan/decisiones.md`) y los tests de aislamiento por empresa y ramal del punto 5 se resuelven en esta tarea (rama de la #199). Si la #199 llega sin ajustar este criterio, se ajusta antes de integrarla.
