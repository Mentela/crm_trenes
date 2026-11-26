---
id: T1-03
titulo: Red ferroviaria: progresivas normalizadas, descendentes y con versión por acto, y la red a una fecha
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-02]
requisitos: [REQ-RED-003, REQ-RED-033]
requiere_humano: false
---

## Objetivo

Dejar resuelto cómo se leen y cambian las progresivas: normalización de los km de los listados, ramales descendentes y versiones con el acto que las ordena. Fija el patrón de vigencia que usan todas las tareas siguientes del módulo: fecha de vigencia, acto o fundamento, autor, marca de retroactivo y consulta a una fecha.

## Criterio de aceptación

- Una función pura de `dominio/` normaliza km con separador de miles con punto, coma decimal y espacios, sin perder las milésimas, y rechaza los que no son km.
- Un ramal con progresivas descendentes (km desde mayor que km hasta) da las mismas longitudes y búsquedas que uno ascendente.
- Un cambio de progresivas exige acto y fecha, conserva la versión anterior y traduce una ubicación guardada antes del cambio a la versión nueva.
- Todo cambio deja fecha de vigencia, acto o fundamento y autor, y queda en la auditoría; uno retroactivo exige fundamento y queda marcado.
- La consulta de un tramo a una fecha pasada devuelve exactamente lo que regía ese día (test con dos cambios sucesivos).
- Pasa REQ-RED-003 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-RED-033 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-14.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- Técnico 24.1.3, 25.3.7.10 y anexo III (ramal F1 de Belgrano, descendente)
- C:/Users/loren/Proyectos/demo_trenes/domain/km.ts

## Notas

- Creada por T0-30 (planificación de la etapa 1).
