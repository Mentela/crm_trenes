---
id: T1-22
titulo: Sucesos: alta y edición del suceso con ubicación por ConsultasDeRed, auditoría, eventos y rutas HTTP
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-04, T1-19, T1-21]
requisitos: [REQ-SUC-001, REQ-SUC-002]
requiere_humano: false
---

## Objetivo

Primer caso de uso del módulo: alta y edición del suceso en una transacción que valida la ubicación con el puerto `ConsultasDeRed`, abre los relojes que corresponden, audita y publica el evento (outbox). Incluye sus rutas HTTP.

## Criterio de aceptación

- La fábrica del módulo recibe `{ consultasDeRed }` (ADR 0009 §2); el caso de uso consulta tramo y alcance dentro de su transacción con la fecha del suceso, y una ubicación fuera de la concesión queda marcada en el suceso.
- Los tests usan una implementación en memoria de `ConsultasDeRed` escrita en el propio módulo; la base es la real.
- El suceso no pasa a «informado» mientras falte alguno de los once datos sin «no aplica» con fundamento.
- Publica `sucesos.suceso_registrado` y `sucesos.suceso_actualizado` con tipo, gravedad, ramal, km y marcas (incendio, derrame, daño ambiental), sin datos personales reservados.
- Rutas de alta, edición, consulta y listado filtrado por el alcance del usuario, con `config.permiso`, esquema, RFC 9457 y OpenAPI.
- Pasa REQ-SUC-001 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-18), con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-002 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-18), con al menos un test que lo nombra en el título.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2
- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/sucesos.ts
- C:/Users/loren/Proyectos/demo_trenes/api/src/rutas.ts
- C:/Users/loren/Proyectos/demo_trenes/api/src/flujo.test.ts

## Notas

- Creada por T0-30 (planificación de la etapa 1).
