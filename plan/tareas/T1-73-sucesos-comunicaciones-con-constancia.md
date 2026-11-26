---
id: T1-73
titulo: Sucesos: comunicaciones con constancia del hecho relevante, del arrollamiento y del informe de pasajeros
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-37, T1-38, T1-39, T1-40]
requisitos: [REQ-SUC-006, REQ-SUC-026, REQ-SUC-028]
requiere_humano: true
---

## Objetivo

Textos y envío con constancia de las comunicaciones del suceso con efecto ante una autoridad o un tercero: hecho relevante al Concedente y la CNRT, registro de la CNRT y ART por arrollamiento, e informe a la CNRT con copia al operador de pasajeros. Los relojes y registros ya existen (T1-27, T1-31, T1-32).

## Criterio de aceptación

- La comunicación del hecho relevante sale con hora y constancia (huella del texto enviado) y cumple su reloj.
- Una colisión con persona con conductor identificado genera las comunicaciones al registro de la CNRT y a la ART con hora y constancia.
- El informe de un suceso con tren de pasajeros sale a la CNRT con copia al operador y constancia de ambos envíos.
- Ningún texto enviado lleva datos personales reservados.
- Las rutas por suceso carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir y los listados filtran con `filtroDeAlcance`, como T1-22, con un test donde un usuario de otra empresa recibe 404.
- Pasa REQ-SUC-006 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-19, T1-27), con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-026 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-18, T1-31), con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-028 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-18, T1-32), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- Contrato 24.3.1; CCT LF art. 34 y CCT UF; convenios con SOFSE del anexo 4

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
