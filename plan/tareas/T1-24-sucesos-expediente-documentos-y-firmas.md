---
id: T1-24
titulo: Sucesos: expediente con documentos, firmas, versiones y acta conjunta, reloj de 5 días hábiles y completitud
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-22, T1-23]
requisitos: [REQ-SUC-008, REQ-SUC-011]
requiere_humano: false
---

## Objetivo

Casos de uso y rutas del expediente: cargar documentos de los formularios del SO-PE-001, firmarlos, versionarlos y presentar el expediente solo cuando está completo, con el reloj de 5 días hábiles.

## Criterio de aceptación

- El reloj del expediente vence al final del quinto día hábil posterior al suceso, sin feriados nacionales, y se cumple al presentarlo.
- No se presenta si falta un documento o una firma de los que pide el tipo de suceso (dominio de T1-20); con operador, el acta conjunta con una sola firma queda pendiente y bloquea la presentación.
- Cada documento y firma se audita y publica su evento; rutas con `config.permiso` y OpenAPI.
- Pasa REQ-SUC-008 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-19, T1-20), con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-011 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-20), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/expediente.ts
- Técnico 8.3.2 y 8.3.3; SO-PE-001 V.1.6 a V.1.11 y V.5

## Notas

- Creada por T0-30 (planificación de la etapa 1).
