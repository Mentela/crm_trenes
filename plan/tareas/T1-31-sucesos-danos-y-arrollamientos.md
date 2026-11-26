---
id: T1-31
titulo: Sucesos: daños de terceros y arrollamientos con costos de la planilla 04, reconstrucción y eventos
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-24]
requisitos: [REQ-SUC-026, REQ-SUC-027]
requiere_humano: false
---

## Objetivo

Registrar los bienes afectados, los recursos y costos de la planilla /04 y la reconstrucción de un daño por terceros, y el circuito interno de un arrollamiento. Las comunicaciones al registro de la CNRT y a la ART con constancia son T1-73.

## Criterio de aceptación

- Un daño por terceros registra los bienes afectados por ramal y km, los costos por área de la /04 y el estado de la reconstrucción hasta su cierre; al firmarse la planilla se publica el evento de costos del suceso para el ERP.
- Una colisión con persona con conductor identificado publica el evento que abre el seguimiento del conductor (PER, etapa 3) y el historial de arrollamientos por trabajador se consulta desde sus sucesos.
- Rutas con `config.permiso` y OpenAPI.
- Toda ruta que cuelga de un suceso (por su id o por el id de un daño o un arrollamiento) carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir; los listados filtran en SQL con `filtroDeAlcance`. Test de integración: un usuario de otra empresa y uno de otro ramal reciben 404 al leer o registrar un daño o un arrollamiento de ese suceso, y no ven nada de ese suceso en los listados.
- Deja REQ-SUC-026 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-73.
- Pasa REQ-SUC-027 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- Contrato 9.3.3 a 9.3.5; SO-PE-001 V.1.3.9 y formulario /04
- CCT LF art. 34 y CCT UF (anexo 4 de los PBCP)

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
