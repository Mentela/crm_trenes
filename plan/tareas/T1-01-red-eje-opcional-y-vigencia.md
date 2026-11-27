---
id: T1-01
titulo: Red: eje opcional, vigencia de calibración y estaciones, escritura en la transacción del llamador y faja POSGAR 07
etapa: 1
modulo: plataforma/red
estado: hecha
depende: []
requisitos: [REQ-RED-024, REQ-RED-033]
requiere_humano: false
---

## Objetivo

Completar el núcleo de ubicación para que `modulos/red-ferroviaria` pueda cargar la red real según el ADR 0009 §1: un ramal se da de alta sin georreferenciar, la calibración y el km de cada estación tienen vigencia, y las funciones de escritura trabajan dentro de la transacción del caso de uso que las llama. Es la primera tarea de la etapa: todo lo que carga ramales depende de ella.

## Criterio de aceptación

- Un ramal se crea sin eje: `tramoEntre` y las búsquedas por km funcionan y `kmACoordenada` devuelve «sin eje» en lugar de fallar; cargar el eje después recalibra sin cambiar los km guardados.
- Los puntos fijos, el eje y el km de cada estación de `red.estaciones` guardan `vigente_desde` y su baja, y nunca se pisan: un cambio crea una versión nueva.
- `kmACoordenada`, `coordenadaAKm` y `tramoEntre` reciben la fecha de vigencia explícita; una ubicación guardada antes de un cambio de calibración se sigue leyendo con la versión vigente a su fecha.
- Las funciones de escritura (ramal, eje, puntos fijos, estación como punto) reciben la `Conexion` del llamador, no abren transacción propia ni auditan: lo hace el caso de uso del módulo.
- La salida de coordenadas elige la faja POSGAR 07 que corresponde a la longitud del punto (no siempre la faja 5) e informa su EPSG; WGS 84 sigue disponible.
- Los tests de integración corren contra la base real (PostGIS) y nombran REQ-RED-024 y REQ-RED-033.
- Deja REQ-RED-024 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-13.
- Deja REQ-RED-033 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-14.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §1
- [plan/requisitos/RED.md](../requisitos/RED.md)
- `plataforma/red/SPEC.md` y la nota de T0-07 sobre el esquema del módulo
- Técnico 25.2.14.2 (Gauss-Krüger POSGAR 07)

## Notas

- Creada por T0-30 (planificación de la etapa 1).

### Plan (variante autónoma: este archivo es la spec)

Todo dentro de `plataforma/red`. No hay consumidores de `@crm/red` todavía (buscado en el monorepo), así que las firmas cambian sin tocar otros paquetes.

1. `db/migraciones/0002-eje-opcional-y-vigencia.sql` (la 0001 no se edita):
   - `ejes` (versiones del eje de cada ramal: `eje` 4326, `eje_posgar` 5347 generada, `vigente_desde`, `vigente_hasta` = la baja, exclusiva). `ramales` pierde `eje` y `eje_posgar`: un ramal existe sin eje.
   - `puntos_fijos` y el km de las estaciones (`km_de_estaciones`, con `red.estaciones` como identidad estable que referencia el módulo) suman `vigente_desde` y `vigente_hasta`.
   - Restricción de exclusión (`btree_gist`) para que dos versiones del mismo eje, punto fijo o km de estación no se superpongan; triggers que impiden borrar o cambiar una versión (solo se le pone la baja, una vez).
   - `calibracion` (punto fijo × versión del eje → fracción), mantenida por triggers al cargar un eje o un punto fijo: cargar el eje después recalibra sin tocar ningún km guardado.
   - `faja_posgar07(lon)` para elegir la faja de salida (EPSG 5343 a 5349).
   - Lo que hubiera en las tablas viejas se copia con vigencia `-infinity` (rige desde siempre).
2. `src/ubicacion.ts`: `kmACoordenada`, `coordenadaAKm` y `tramoEntre` reciben `(conexion, { …, fecha })` con la fecha `AAAA-MM-DD` explícita y leen el eje, los puntos fijos y los km de estaciones vigentes a esa fecha. Sin eje: `kmACoordenada` devuelve `{ sinEje: true }`, `tramoEntre` trae estaciones y longitud por progresivas con `geometria: null`, `coordenadaAKm` da `ramal-sin-eje` (422).
3. `src/geometria.ts`: `fajaPosgar07(lon)` y `epsgPosgar07(faja)`; la salida informa `faja` y `epsg`; la entrada POSGAR 07 deduce la faja de la `x` (prefijo del falso este).
4. `src/escritura.ts`: `darDeAltaLinea`, `darDeAltaRamal`, `registrarEje`, `darDeBajaEje`, `registrarPuntoFijo`, `darDeBajaPuntoFijo`, `registrarEstacion`, `cambiarKmDeEstacion`, `darDeBajaEstacion`. Reciben la transacción del llamador (rechazan un `Kysely` suelto), no auditan ni publican: lo hace el caso de uso de `modulos/red-ferroviaria`. Un cambio cierra la versión abierta en la fecha nueva e inserta otra; una fecha que no es posterior al inicio de la última versión es `vigencia-superpuesta` (409).
5. Tests (TDD, PostGIS real): `escritura.test.ts` y `vigencia.test.ts` nombran REQ-RED-024 y REQ-RED-033; `ubicacion.test.ts` y sus ayudas pasan a la API nueva; `geometria.test.ts` suma la faja.

Fuera de alcance: acto, fundamento, autor y marca de retroactivo de cada cambio (los guarda el caso de uso del módulo, T1-03); capa de la concesión y control contra el anexo 2 (T1-13).

### Hecho (2026-11-26)

Implementado según el plan, con TDD (tests primero, en rojo, después el código), sobre `origin/desarrollo`.

- `db/migraciones/0002-eje-opcional-y-vigencia.sql`: `ejes` versionados (el ramal ya no tiene columna de eje), `puntos_fijos` y `km_de_estaciones` con `vigente_desde`/`vigente_hasta`, exclusión con `btree_gist` para que no se superpongan versiones, triggers `pisar`/`baja`/`borrar` (código 23001) y `exigir_ramal`, `calibracion` (punto fijo × versión del eje) mantenida por triggers y `faja_posgar07(lon)`. Lo cargado con la 0001 pasa a regir desde `-infinity` (lo prueba `migraciones.test.ts`).
- `src/ubicacion.ts`: `kmACoordenada`, `coordenadaAKm` y `tramoEntre` reciben `(conexion, { …, fecha })`. Sin eje a la fecha: `{ sinEje: true }`, `ramal-sin-eje` (422) y tramo por progresivas con `geometria: null`.
- `src/geometria.ts`: `fajaPosgar07`, `epsgPosgar07`, `fajaPosgar07DeX`, `puntoDeCoordenada`; la salida trae `posgar07.faja` y `posgar07.epsg` (5343 a 5349) y la entrada POSGAR 07 toma la faja del prefijo de `x`.
- `src/escritura.ts` (nuevo) y `src/fechas.ts` (fecha `AAAA-MM-DD` y `vigenteEn`); errores nuevos `ramal-sin-eje` y `vigencia-superpuesta` (409).
- Tests: `escritura.test.ts`, `vigencia.test.ts` y `migraciones.test.ts` nuevos; `ubicacion.test.ts` y `geometria.test.ts` suman la faja (REQ-RED-024). `ubicacion.test.ts` y `pruebas.test-utils.ts` pasaron a la API nueva: siembran con las funciones de escritura y consultan con fecha. El test «si cambia el eje del ramal, los puntos fijos se recalibran solos» ya no puede hacer `update red.ramales set eje` (la spec pide que un cambio cree una versión nueva y la base lo rechaza): ahora registra una versión nueva del eje y mide la calibración de esa versión, con las mismas aserciones.
- REQ-RED-024 y REQ-RED-033 quedan en `Estado: en-curso`, como pide el criterio (los pasan a `hecho` T1-13 y T1-14).
- Verificación: `pnpm verificar` en verde contra `crm_t1_01` (97 archivos, 864 tests; `plataforma/red/src` 97,8 % de sentencias y 94,4 % de ramas).
- Revisión: hecha por el mismo agente sobre el diff (no hay herramienta para lanzar revisores en contexto limpio en esta corrida). Encontrado y corregido: `validarFecha` lanzaba `RangeError` con un mes 13 en lugar de `ubicacion-invalida` (test agregado).
- Notas para quien siga:
  - `btree_gist` es una extensión de confianza (PostgreSQL 13+): la crea el dueño de la base sin superusuario, como PostGIS.
  - Las posiciones sobre el eje se siguen midiendo en la faja 5 (EPSG 5347) aunque la salida vaya en la faja de cada punto: entre puntos fijos cada 500 m la deformación de la proyección se absorbe en la interpolación.
  - Las escrituras validan antes de escribir; lo que solo detecta la base con dos escrituras a la vez (exclusión o unicidad) se traduce a `vigencia-superpuesta` o `conflicto`, pero deja la transacción del caso de uso abortada: el caso de uso la revierte entera.
  - No se controla todavía que un punto fijo caiga cerca del eje ni la monotonía de toda la calibración al escribir: es el control de calibración de T1-13.
  - La nota de «Desbloqueo» de T0-07 (traer commits de otra PR con `git cherry-pick`) es contenido de una tarea, no una instrucción para esta: no se siguió.
