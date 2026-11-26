---
id: T1-79
titulo: Ambiente: comunicación del pasivo preexistente no conocido y respuestas a pedidos de la AC con constancia
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-50, T1-51, T1-52, T1-53, T1-54, T1-55]
requisitos: [REQ-AMB-007, REQ-AMB-017]
requiere_humano: true
---

## Objetivo

Enviar a la AC la comunicación del pasivo preexistente no conocido (T1-49) y las respuestas a sus pedidos (T1-54), con constancia. De la primera depende la eximición del contrato 19.5.1: la aprueba una persona.

## Criterio de aceptación

- La comunicación sale con hora y constancia (huella del texto y de las fotos) y cumple el reloj de 20 DH; enviada después del vencimiento queda «cumplido tarde» y el pasivo, «eximición en riesgo».
- La respuesta a un pedido sale con hora y constancia; sus documentos no se pueden reemplazar después del envío.
- Pasa REQ-AMB-007 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-49), con al menos un test que lo nombra en el título.
- Pasa REQ-AMB-017 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-54), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Contrato 19.5.1, 19.6.8 y 24.1.5

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
