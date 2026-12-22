---
id: T1-72
titulo: Sucesos: plantillas versionadas del parte diario y del registro semestral y su envío con constancia a la CNRT
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-37, T1-38, T1-39, T1-40, T1-142, T1-145, T1-349]
requisitos: [REQ-SUC-014, REQ-SUC-015, REQ-SUC-018]
requiere_humano: true
---

## Objetivo

Emitir el parte diario y el registro semestral con plantillas versionadas de `@crm/informes` sobre el contenido de T1-36, y registrar su envío a la CNRT con hora y constancia. Es una presentación ante la autoridad: la aprueba una persona.

## Criterio de aceptación

- Los campos y el orden del registro salen de una plantilla versionada; cambiarla no altera los ya emitidos, que se regeneran idénticos con su versión.
- El PDF del parte diario se arma con el contenido corregido por T1-142 (sin el tope de 1000 sucesos abiertos, con la forma que eligió: paginado o novedades del día separadas de los abiertos anteriores) y el registro con la fila al corte de T1-142.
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
- Ajustada por T1-139 (revisión de la PR #162): depende de T1-142 (contenido del parte sin tope, fila del registro al corte, plazo de remisión) y de T1-145 (el worker corre la alerta del día sin parte y el reloj de remisión), para que el cierre de REQ-SUC-014 y REQ-SUC-018 quede en la última tarea.
- Ajustada por [T1-371](T1-371-plan-seguimientos-de-la-391-la-404-y-la-tanda-10.md) (2026-12-22): depende de [T1-349](T1-349-sucesos-el-cursor-del-parte-diario-respeta-el-alcance-y-no-depende-de-la-fila-actual.md). El parte que se envía a la CNRT se arma sobre el parte paginado, y hoy su cursor puede repetir u omitir un suceso y revelar uno fuera del alcance (revisión de la PR #364).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
