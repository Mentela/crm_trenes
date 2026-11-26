---
id: T1-72
titulo: Sucesos: plantillas versionadas del parte diario y del registro semestral y su envío con constancia a la CNRT
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-37, T1-38, T1-39, T1-40]
requisitos: [REQ-SUC-014, REQ-SUC-015, REQ-SUC-018]
requiere_humano: true
---

## Objetivo

Emitir el parte diario y el registro semestral con plantillas versionadas de `@crm/informes` sobre el contenido de T1-36, y registrar su envío a la CNRT con hora y constancia. Es una presentación ante la autoridad: la aprueba una persona.

## Criterio de aceptación

- Los campos y el orden del registro salen de una plantilla versionada; cambiarla no altera los ya emitidos, que se regeneran idénticos con su versión.
- Regenerar el registro con la misma versión y corte da el mismo archivo (huella igual).
- El envío del parte y del registro queda con hora y constancia (huella del archivo) y cumple sus relojes y la alerta de día sin parte.
- Las rutas por suceso carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir y los listados filtran con `filtroDeAlcance`, como T1-22, con un test donde un usuario de otra empresa recibe 404.
- Pasa REQ-SUC-014 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-36), con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-015 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-018 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-36), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- `plataforma/informes` (plantilla de parte diario de ejemplo)
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/plantillas.ts
- Técnico 8.4.1; SO-PE-001 formulario /01

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
