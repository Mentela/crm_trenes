---
id: T0-07
titulo: Red: ramal y km como fuente de verdad, PostGIS
etapa: 0
modulo: plataforma/red
estado: lista
depende: [T0-02]
requisitos: [REQ-PLA-007]
requiere_humano: false
---

## Objetivo

Paquete `@crm/red`: esquema `red` con líneas, ramales, eje (LineString en POSGAR 07 / EPSG 5347 y WGS84), estaciones con km, y funciones `kmACoordenada`, `coordenadaAKm` y `tramoEntre`. Solo la plataforma de ubicación: la carga de la red real es una tarea de la etapa 1.

## Criterio de aceptación

- REQ-PLA-007: una ubicación por ramal y km se convierte a coordenadas y de vuelta con error < 10 m sobre el eje de prueba
- REQ-PLA-007: se puede expresar en POSGAR 07
- Consulta de elementos de un tramo entre dos km < 300 ms con 5.000 elementos sembrados

## Fuentes

- C:/Users/loren/Proyectos/demo_trenes/domain/km.ts
- Técnico 25.2.14.2; anexo III (catálogo de tramos)

## Notas

- (sin notas)
