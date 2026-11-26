---
id: T1-78
titulo: Ambiente: presentación de la línea de base y del SGAS a la AC con constancia
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-50, T1-51, T1-52, T1-53, T1-54, T1-55]
requisitos: [REQ-AMB-003, REQ-AMB-004]
requiere_humano: true
---

## Objetivo

Armar y presentar a la AC la versión congelada de la línea de base (T1-47) y la versión del SGAS (T1-48), con fecha y constancia. Es una presentación ante la autoridad: la aprueba una persona.

## Criterio de aceptación

- La presentación de la línea de base queda con fecha y constancia (huella del paquete con puntos, pasivos y fotos) y cumple su reloj.
- La presentación del SGAS queda con fecha y constancia y cumple su reloj.
- Pasa REQ-AMB-003 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-47), con al menos un test que lo nombra en el título.
- Pasa REQ-AMB-004 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-48), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Contrato 19.1, 19.4.1 a 19.4.3 y 19.6.1; anexo IV 5.5

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
