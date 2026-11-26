---
id: T1-50
titulo: Ambiente: remediación de los pasivos a cargo del concesionario
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-49]
requisitos: [REQ-AMB-008]
requiere_humano: false
---

## Objetivo

Seguir la remediación de cada pasivo a cargo del concesionario hasta su cierre con evidencia.

## Criterio de aceptación

- Un pasivo a cargo del concesionario tiene responsable, plan con fecha comprometida y estado; no pasa a «remediado» sin evidencia de cierre (fotos con huella y, si corresponde, informe o análisis).
- Una fecha comprometida vencida sin remediar genera una alerta (tarea programada).
- El listado de pasivos abiertos a cargo del concesionario se emite por línea con fecha de corte.
- Pasa REQ-AMB-008 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Contrato 19.5.2 a 19.5.4

## Notas

- Creada por T0-30 (planificación de la etapa 1).
