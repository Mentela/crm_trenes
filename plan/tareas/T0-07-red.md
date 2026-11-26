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

### Plan (variante autónoma: este archivo es la spec)

Paquete `@crm/red` en `plataforma/red`, depende de `@crm/db` y `@crm/nucleo`. Sin HTTP ni pantallas: es la plataforma de ubicación que usan los módulos.

1. `db/migraciones/0001-lineas-ramales-estaciones.sql` (esquema `red`):
   - `lineas` (código, nombre) y `ramales` (id, línea, nombre, `eje` LineString en WGS84 / EPSG 4326 y `eje_posgar` LineString en POSGAR 07 Gauss-Krüger faja 5 / EPSG 5347, derivada con `ST_Transform` como columna generada).
   - `puntos_fijos` (ramal, km, ubicación): los puntos de km conocido que calibran el eje (técnico 25.2.14.2: puntos fijos cada 500 m referidos a POSGAR 07). Un trigger guarda la fracción del eje donde cae cada punto y la recalcula si cambia el eje; índices por (ramal, km) y (ramal, fracción).
   - `estaciones` (ramal, nombre, km): se guardan solo por km; sus coordenadas se derivan. Índice por (ramal, km).
2. `src/calibracion.ts`: dominio puro. Interpolación lineal por tramos km ↔ fracción del eje entre puntos fijos, extrapolando con el intervalo extremo y rechazando lo que cae fuera del eje; calibración no monótona → error. Migrado de `EjeKilometrico.interpolar` de `demo_trenes/domain/km.ts`.
3. `src/ubicacion.ts`: `kmACoordenada(db, ramal, km)` → WGS84 y POSGAR 07; `coordenadaAKm(db, ramal, coordenada)` acepta WGS84 o POSGAR 07 y devuelve km y desvío al eje; `tramoEntre(db, ramal, kmDesde, kmHasta)` → geometría GeoJSON del tramo, longitud y estaciones; `enTramo(tramo)` filtro Kysely/SQL por (ramal, km) para que cada módulo consulte sus elementos de un tramo. Solo se traen los puntos fijos vecinos al km o a la fracción (índices), no toda la calibración.
4. `src/errores.ts`: `ubicacion-invalida` (400), `km-fuera-del-ramal` y `ramal-sin-calibrar` (422); ramal inexistente con `noEncontrado`.
5. `src/esquema.ts` (tipos Kysely de `red.*`), `src/geometria.ts` (`lineaWgs84`, `puntoWgs84` para escribir geometrías) y `src/migraciones.ts` (`fuenteDeMigracionesRed` para que los tests de otros paquetes migren `red`).
6. Tests (TDD, integración contra PostgreSQL + PostGIS real con `crearBaseDePrueba`): ida y vuelta km → coordenada → km con error < 10 m sobre un eje de prueba sobre el meridiano 60° O comparado con `ST_Project` geodésico; expresión en POSGAR 07 (y entrada en POSGAR 07); tramo entre dos km con 5.000 elementos sembrados en < 300 ms. Unit tests de la calibración.

Fuera de alcance: carga de la red real (etapa 1), endpoints, mapas, y escritura auditada de la red (la hará `modulos/red` con auditoría y outbox).
