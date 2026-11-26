---
id: T1-32
titulo: Sucesos: convenios de pasajeros con su vínculo, estadística y reloj de demandas
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-22]
requisitos: [REQ-SUC-028, REQ-SUC-029]
requiere_humano: false
---

## Objetivo

Vincular cada suceso con un tren de pasajeros al convenio que corresponde, emitir la estadística por convenio y período y controlar el aviso de demandas y reclamos al operador. El informe a la CNRT con copia al operador es T1-73.

## Criterio de aceptación

- Un suceso con un tren de pasajeros queda vinculado a su convenio (catálogo con plazo y calendario de cada uno).
- Una demanda vinculada abre un reloj con el plazo y el calendario del convenio (48 h corridas o 2 días hábiles) que se cumple con el aviso enviado con copia adjunta y constancia.
- La estadística de accidentes por convenio y período sale reproducible.
- Toda ruta que cuelga de un suceso (por su id o por el id de una demanda vinculada) carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir; los listados filtran en SQL con `filtroDeAlcance`. Test de integración: un usuario de otra empresa y uno de otro ramal reciben 404 al vincular ese suceso a un convenio o registrar una demanda, y no ven nada de ese suceso en los listados.
- Deja REQ-SUC-028 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-73.
- Pasa REQ-SUC-029 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-19), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- Convenios con SOFSE del anexo 4 de los PBCP; circular 5, consulta 98

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
