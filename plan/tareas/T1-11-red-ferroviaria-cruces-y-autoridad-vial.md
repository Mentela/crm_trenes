---
id: T1-11
titulo: Red ferroviaria: condición legal de los cruces y autoridad vial de cada paso a nivel
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-10]
requisitos: [REQ-RED-014, REQ-RED-015]
requiere_humano: false
---

## Objetivo

Registrar la condición legal de cada cruce (autorizado, no autorizado, sin dato) con las acciones legales y la autoridad vial de cada PaN vehicular, base de la exposición del anexo IV 5.3.3 y del reclamo de pago por las señales.

## Criterio de aceptación

- Un paso vehicular no autorizado sin acción legal registrada (fecha, tipo y constancia) aparece en el listado de exposición con 10.000 UP; registrar la acción lo saca del listado.
- Cada PaN vehicular tiene su autoridad vial o «sin dato»; el listado por autoridad vial devuelve los PaN con P.1 y P.3 colocadas por el concesionario y la fecha de colocación.
- La baja de un cruce conserva su historia (la baja por el cierre que informa sucesos es T1-41).
- Deja REQ-RED-014 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-41.
- Pasa REQ-RED-015 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- Anexo IV 5.3.3; SO-PE-001 V.3.3.4
- Técnico 25.3.10.4 y 27.10.3 a 27.10.6 (Dto. 747/1988)

## Notas

- Creada por T0-30 (planificación de la etapa 1).
