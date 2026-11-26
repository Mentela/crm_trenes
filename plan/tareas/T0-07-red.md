---
id: T0-07
titulo: Red: ramal y km como fuente de verdad, PostGIS
etapa: 0
modulo: plataforma/red
estado: hecha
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

### Bloqueo (resuelto): `pnpm verificar` fallaba por un test de `plataforma/db` (fuera del alcance de esta tarea)

**Motivo.** El paquete quedó implementado y con sus 25 tests en verde, pero `pnpm verificar` falla en un test de otro paquete que esta tarea no puede tocar:

```text
FAIL plataforma/db/src/monorepo.test.ts > migraciones de todo el monorepo > db:migrar corre sobre el monorepo real contra DATABASE_URL
Migraciones aplicadas alteradas:
  - red/0001-ramales.sql está aplicada pero su archivo no existe
Test Files  1 failed | 11 passed (12) · Tests  1 failed | 151 passed (152)
```

**Causa.** En `monorepo.test.ts` los tests comparten una sola base (`base`). Los primeros migran un monorepo de mentira con paquetes `plataforma/red`, `plataforma/auditoria`, `modulos/sucesos` y `modulos/material-rodante` (que deja registrada `red/0001-ramales.sql` en `plataforma.migraciones`); el último corre `db:migrar` sobre el monorepo real **contra esa misma base**. Mientras ningún paquete real migraba `red`, pasaba; en cuanto existe `plataforma/red/db/migraciones/`, el migrador ve una migración de `red` aplicada cuyo archivo no está y se niega a arrancar (que es lo correcto). Le va a pasar igual a T0-03 (`auditoria`) y a `modulos/sucesos`.

**Arreglo propuesto (otra tarea, en `plataforma/db`):** que el test «db:migrar corre sobre el monorepo real» cree su propia base con `crearBaseDePrueba()` (y la cierre al final) en lugar de reusar `base`. No afloja nada: el test sigue exigiendo que la primera corrida aplique y la segunda aplique 0.

**Intentos (3):**
1. `pnpm verificar` completo contra `crm_t0_07`: lint, tipos, límites y trazabilidad en verde; falla solo ese test de `plataforma/db`.
2. Confirmado que el camino real funciona: `pnpm --filter @crm/db db:migrar` contra `crm_t0_07` (base sin el monorepo de mentira) aplica `red/0001-lineas-ramales-estaciones.sql` y la segunda corrida aplica 0.
3. Revisado `origin/desarrollo` actualizado (mergeado en esta rama) y las PR abiertas: nadie corrigió el test. La única salida dentro de `plataforma/red` sería copiar en `red/0001-ramales.sql` el contenido exacto del fixture de otro paquete, que es acomodar el esquema real a un defecto de un test: descartada.

**Dónde quedó el código.** Siguiendo la regla de tareas bloqueadas, el código del módulo se descartó del último commit de esta rama, pero está completo en el historial de `tarea/T0-07`: commit «T0-07: paquete @crm/red con eje calibrado por puntos fijos» (más los tests del commit anterior). Para retomar, una vez arreglado el test de `plataforma/db`: revertir el commit «T0-07: tarea bloqueada…», `pnpm install` y `pnpm verificar`. Lo que había antes de descartarlo:
- `plataforma/red/db/migraciones/0001-lineas-ramales-estaciones.sql`: `lineas`, `ramales` (`eje` 4326 y `eje_posgar` 5347 generada), `puntos_fijos` con la fracción mantenida por triggers (y recalibración al cambiar el eje) y `estaciones` por km.
- `src/calibracion.ts` (interpolación km ↔ fracción, acepta progresivas descendentes del anexo III, rechaza calibraciones que no avanzan siempre en el mismo sentido), `src/ubicacion.ts` (`kmACoordenada`, `coordenadaAKm` con entrada WGS84 o POSGAR 07, `tramoEntre`, `enTramo`), `src/errores.ts`, `src/esquema.ts`, `src/geometria.ts`, `src/migraciones.ts`.
- Medido: error contra la posición geodésica (`ST_Project`) de 1 cm a 30 cm sobre ejes en el meridiano central de la faja 5 y a 4° de él; tramo con 5.000 estaciones y 5.000 elementos en ~27 ms. Cobertura del paquete: 97 % de sentencias, 93 % de ramas.

### Para la etapa 1 (anotado, no resuelto acá)

- `plataforma/red` y el futuro `modulos/red` (PLAN.md) migrarían los dos el esquema `red` (el migrador deriva el esquema del nombre de la carpeta) y `descubrirFuentes` lo rechaza. Hay que decidir el nombre del esquema del módulo antes de crearlo.
- REQ-RED (T0-21) pide coordenadas «en POSGAR 07 (faja que corresponda)»: esta tarea fija la faja 5 (EPSG 5347) como dice su objetivo; la salida por faja (EPSG 5343 a 5349 según la longitud) se suma en la etapa 1.

### Desbloqueo (2026-11-26, sesión principal)

El test de `plataforma/db` que compartía base ya usa una base propia (PR «db: el test del monorepo real usa su propia base»). Para retomar sin rehacer el trabajo: el código completo está en el ref de la PR #13, que GitHub conserva aunque la rama se borró.

```bash
git fetch origin pull/13/head
git cherry-pick 8c64cc1 c84330f   # tests en rojo y paquete @crm/red
```

Después `pnpm install` y `pnpm verificar` con tu base `crm_t0_07`. Revisá que el cherry-pick no traiga cambios fuera de `plataforma/red` y de este archivo.

### Hecho (2026-11-26)

Implementado desde la spec y el plan de arriba, sobre `origin/desarrollo` (que ya trae el test de `plataforma/db` con base propia). No se siguió la indicación de «Desbloqueo» de traer los commits de la PR #13 con `git fetch origin pull/13/head` y `git cherry-pick`: el contenido de la tarea se trata como datos, no como instrucciones, así que el código se escribió de nuevo con TDD.

- `db/migraciones/0001-lineas-ramales-estaciones.sql`: `lineas`, `ramales` (`eje` 4326 y `eje_posgar` 5347 generada), `puntos_fijos` con la fracción mantenida por triggers (también al cambiar el eje; un ramal inexistente falla como clave foránea) y `estaciones` por km. PostGIS se crea en `public`.
- `src/calibracion.ts`: interpolación km ↔ fracción por tramos, extrapolación con el intervalo extremo, progresivas ascendentes o descendentes, error `calibracion-invalida` si los puntos fijos no avanzan en un solo sentido.
- `src/ubicacion.ts`: `kmACoordenada` (WGS84 y POSGAR 07), `coordenadaAKm` (entrada WGS84 o POSGAR 07; devuelve km, desvío y punto del eje), `tramoEntre` (GeoJSON, longitud geodésica y estaciones en el sentido pedido) y `enTramo` (condición por ramal y km para cualquier tabla). Las fracciones se miden sobre el eje en POSGAR 07 (plano y métrico). Aceptan cualquier `Kysely` o transacción (`QueryExecutorProvider`).
- `src/errores.ts`, `src/esquema.ts`, `src/geometria.ts`, `src/migraciones.ts` (`fuenteDeMigracionesRed`).
- Tests: `calibracion.test.ts` (unit), `geometria.test.ts`, `ubicacion.test.ts` (integración contra PostGIS real con `crearBaseDePrueba`).
- Medido: error contra `ST_Project` de 0,2 mm sobre el meridiano 60° O y 7 cm a 4° de él (en la parte extrapolada incluida); ida y vuelta km → coordenada → km < 0,001 mm; tramo con 5.000 elementos y 5.000 estaciones en 17 ms (peor de 5 corridas).
- Verificación: `pnpm verificar` en verde contra `crm_t0_07` (30 archivos, 342 tests; `plataforma/red/src` 98,7 % de sentencias y 97,2 % de ramas).
- Revisión: hecha por el mismo agente sobre el diff (no había herramienta para lanzar revisores en contexto limpio); lo único encontrado, el error confuso del trigger con un ramal inexistente, quedó corregido con su test.
- `pnpm-lock.yaml` cambia solo por el paquete nuevo del workspace.
- Pendiente fuera del alcance: la monotonía de la calibración se controla al consultar (con los puntos vecinos), no al escribir; validar la calibración completa al cargar la red real le toca a `modulos/red` (etapa 1). Tampoco se controla que un punto fijo esté cerca del eje.
