---
id: T1-28
titulo: Sucesos: inicio de trabajos y normalización con precaución de velocidad
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-22]
requisitos: [REQ-SUC-004, REQ-SUC-005, REQ-SUC-033]
requiere_humano: false
---

## Objetivo

Registrar el inicio de los trabajos de restitución y la normalización del tramo, que cumplen sus relojes, con la duración de la interrupción y el control de la precaución de velocidad.

## Criterio de aceptación

- Registrar la hora de inicio de los trabajos cumple el reloj de restitución (o lo deja «cumplido tarde»); normalizar cumple el reloj objetivo de restablecimiento y guarda la hora real y la duración de la interrupción por ramal.
- Un suceso con daños en la vía no se normaliza sin el número del boletín de precaución (dato; los boletines son de BOL en la etapa 2) o la constancia fundada de que no hace falta.
- Publica `sucesos.suceso_normalizado`; rutas con `config.permiso` y OpenAPI.
- Toda ruta que cuelga de un suceso (por su id o por el id de su normalización) carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir; los listados filtran en SQL con `filtroDeAlcance`. Test de integración: un usuario de otra empresa y uno de otro ramal reciben 404 al registrar el inicio de los trabajos o normalizar ese suceso, y no ven nada de ese suceso en los listados.
- Pasa REQ-SUC-004 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-19), con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-005 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-19), con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-033 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/sucesos.ts
- Técnico 8.3.1 y 24.3.3; contrato 7.6.4.1 y 7.6.4.5; anexo IV 5.2

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
