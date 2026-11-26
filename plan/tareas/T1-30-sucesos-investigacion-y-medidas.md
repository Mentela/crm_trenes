---
id: T1-30
titulo: Sucesos: informe de investigación, medidas correctivas con eficacia y cierre del suceso
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-24]
requisitos: [REQ-SUC-009, REQ-SUC-013]
requiere_humano: false
---

## Objetivo

Registrar la investigación del suceso y sus medidas correctivas hasta verificar su eficacia, y cerrar el suceso solo cuando se cumple lo que pide el técnico 8.3.

## Criterio de aceptación

- Un suceso no se cierra sin un informe de investigación firmado con al menos una causa y una medida con responsable y fecha, o el fundamento de por qué no hacen falta.
- Cada medida tiene origen (investigación propia, CNRT, JST u otra), responsable y vencimiento; no pasa a «cumplida» sin evidencia ni a «verificada» sin la evaluación de eficacia.
- Una medida vencida sin cumplir genera una alerta (tarea programada exportada en `src/worker.ts`).
- Rutas con `config.permiso` y OpenAPI.
- Pasa REQ-SUC-009 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-013 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/sucesos.ts
- Técnico 8.2 y 8.3.3 a 8.3.5; contrato 7.6.3.1 y 7.6.4.4

## Notas

- Creada por T0-30 (planificación de la etapa 1).
