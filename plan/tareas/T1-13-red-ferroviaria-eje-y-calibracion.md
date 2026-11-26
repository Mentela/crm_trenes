---
id: T1-13
titulo: Red ferroviaria: eje georreferenciado, capa de la concesión y calibración contra las estaciones del anexo 2
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-06, T1-09]
requisitos: [REQ-RED-024]
requiere_humano: false
---

## Objetivo

Cargar la geometría del eje de los tramos en operación (con las funciones de escritura de `plataforma/red` dentro de la transacción del caso de uso) y generar la capa geográfica de la concesión vigente, con el control de calibración contra las estaciones con coordenadas.

## Criterio de aceptación

- Cada tramo en operación tiene geometría del eje; la capa de la concesión se genera solo con los tramos del alcance vigente a la fecha pedida.
- Para cada estación con coordenadas del anexo 2 se calcula la distancia entre su posición y la que da su km sobre el eje; las que superan el umbral configurado salen listadas para calibrar.
- Las coordenadas se piden en POSGAR 07 (faja que corresponda) y en WGS 84.
- Pasa REQ-RED-024 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-01), con al menos un test que lo nombra en el título.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §1
- [plan/requisitos/RED.md](../requisitos/RED.md)
- Técnico 25.2.14.2; PBCG 2.1.1.85 a 2.1.1.87; circular 5, C62
- C:/Users/loren/Proyectos/demo_trenes/web/src/paginas/Mapa.tsx
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/red.ts

## Notas

- Creada por T0-30 (planificación de la etapa 1).
