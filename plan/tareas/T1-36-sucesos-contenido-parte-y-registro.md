---
id: T1-36
titulo: Sucesos: contenido del parte diario y del registro semestral, alerta de día sin parte y reloj de remisión
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-28, T1-30]
requisitos: [REQ-SUC-014, REQ-SUC-018]
requiere_humano: false
---

## Objetivo

Calcular qué entra en el parte diario del día D y en el registro semestral, con la alerta de día sin parte y el reloj de remisión del registro. La plantilla versionada y el envío con constancia a la CNRT son T1-72.

## Criterio de aceptación

- El parte del día D incluye los sucesos con fecha D, los anteriores todavía abiertos, sus ampliaciones y los cortes de vía vigentes; un día sin parte enviado genera una alerta.
- El registro de un semestre (contado desde la TdP) incluye todos los accidentes e incidencias del período con los siete campos por fila; con la misma fecha de corte da el mismo contenido.
- Un reloj avisa antes de la fecha de remisión configurable; alertas y reloj son tareas programadas en `src/worker.ts`.
- El parte y el registro se arman solo con los sucesos dentro del alcance de quien los pide (`filtroDeAlcance` en SQL); sus rutas por id usan `exigir()` sobre el suceso, con un test donde un usuario de otra empresa no ve sucesos ajenos en el contenido.
- Deja REQ-SUC-014 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-72.
- Deja REQ-SUC-018 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-72.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/reportes.ts
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/plantillas.ts
- Técnico 8.4.1; SO-PE-001 V.1.5 y formulario /01

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
