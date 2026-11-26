---
id: T1-07
titulo: Red ferroviaria: capas de atributos por segmento y clase de vía recibida, actual, exigida y meta
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-05]
requisitos: [REQ-RED-008, REQ-RED-009]
requiere_humano: false
---

## Objetivo

Guardar cada atributo de la vía como una capa de segmentos con su propia partición e importar las del anexo III del técnico, con la clase de vía en sus tres versiones y la meta a una fecha.

## Criterio de aceptación

- Cada capa (clase, velocidad, carga por eje, superestructura, intervención, régimen) es independiente; dos segmentos vigentes de una capa no se superponen en un ramal; la consulta por ramal y km devuelve el valor de cada capa o «sin dato», y el listado de huecos por capa y línea sale con sus km.
- Cada segmento guarda la clase recibida, la actual por velocidad y la exigida (de la columna que corresponde a la línea), más la intervención; la exigida no se edita sin un acto de la AC.
- Dada una fecha, el dominio devuelve la clase meta (recibida antes de TdP + 2 años o con OO u OP comprometida sin habilitar; exigida después) y la brecha en km por línea; un segmento sin dato no cuenta como cumplido.
- La importación usa el informe de carga de T1-05.
- El puerto `ConsultasDeRed` crece con clase, velocidad y carga por eje.
- Pasa REQ-RED-008 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-RED-009 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- Técnico anexo III, p. 511 a 531; 26.2.6 y 26.4.5
- Contrato 9.6.7 y 28.3.1.1 inc. 10; circular 5, C121 a C127

## Notas

- Creada por T0-30 (planificación de la etapa 1).
