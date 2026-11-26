---
id: T1-47
titulo: Ambiente: versiones congeladas de la línea de base, acto de la AC, reloj hasta la TdP y exportación de pasivos
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-46]
requisitos: [REQ-AMB-002, REQ-AMB-003]
requiere_humano: false
---

## Objetivo

Congelar la línea de base en versiones con la huella de su contenido y registrar el acto de la AC que la aprueba u observa, con el reloj que vence en la TdP. La presentación con constancia ante la AC es T1-78.

## Criterio de aceptación

- Congelar crea una versión con la huella de puntos, pasivos y fotos; un cambio posterior crea una versión nueva y conserva la anterior.
- La versión pasa a «aprobada» u «observada» solo al registrar el acto de la AC con su fecha.
- Un reloj vence en la fecha de TdP configurada y avisa antes si no hay versión presentada (tarea programada en `src/worker.ts`).
- El listado de pasivos por línea y ramal se exporta con fotos y coordenadas.
- Pasa REQ-AMB-002 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-46), con al menos un test que lo nombra en el título.
- Deja REQ-AMB-003 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-78.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Contrato 19.4.1 a 19.4.3; anexo IV 5.5

## Notas

- Creada por T0-30 (planificación de la etapa 1).
