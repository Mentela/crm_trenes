---
id: T1-230
titulo: Red, prioridad alta: crm_app lee la red con USAGE en el esquema red y SELECT en sus tablas, y nada más
etapa: 1
modulo: plataforma/red
estado: lista
depende: []
requisitos: [REQ-PLA-007]
requiere_humano: true
---

## Objetivo

Pedido de la sesión de revisión del 2026-12-09, decidido por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Permisos de `crm_app` sobre el esquema `red`»), a partir de la revisión de la PR #236 (T1-61): el mismo hueco que T1-227 cierra para `eventos` está en `red`.

`plataforma/red` es la plataforma de ubicación de todos los módulos (REQ-PLA-007; ADR 0009 §1), y sus dos migraciones (`plataforma/red/db/migraciones/0001-lineas-ramales-estaciones.sql` y `0002-eje-opcional-y-vigencia.sql`) no otorgan nada a `crm_app`: no hay ningún `otorgar_a_app` ni `grant` en `plataforma/red`. La API atiende como `crm_app` (`apps/api/src/arranque.ts`, líneas 4 a 7; ADR 0011), así que en producción falla con «permission denied for schema red» toda ruta que lee la red: las lecturas de `modulos/red-ferroviaria` (sus rutas son solo `GET`: `src/http/index.ts`) y las escrituras de otros módulos que validan el ramal o la línea o pasan el km a coordenadas antes de escribir:

- `modulos/acceso/src/aplicacion/comun.ts`, línea 74 (`select codigo from red.lineas`);
- `modulos/ambiente/src/aplicacion/comun.ts`, líneas 87, 347 y 357 (`red.ramales`, `red.lineas`) y `kmACoordenada` (líneas 97 y 118), que lee `red.ejes`, `red.puntos_fijos` y `red.calibracion` y llama a `red.faja_posgar07` (`plataforma/red/src/ubicacion.ts`, líneas 78 a 128);
- `modulos/bienes/src/aplicacion/bienes.ts` (líneas 217 y 244), `ocupaciones.ts` (línea 183) y `anexos.ts` (línea 375);
- `modulos/peaje/src/aplicacion/peajeMaximo.ts`, línea 111.

Los tests no lo ven porque migran y atienden con la credencial dueña (`plataforma/red/src/pruebas.test-utils.ts`, líneas 23 a 25; los `entorno.test-utils.ts` de los módulos), como pasaba con `eventos`. Ya lo anotaba T1-02 (Notas, «Pendientes fuera del módulo»: «`crm_app` todavía no tiene USAGE sobre los esquemas `red`, `auditoria` ni `eventos`»); `auditoria` lo cerró T0-42 y `eventos` lo cierra T1-227, pero `red` no tenía tarea.

## Criterio de aceptación

- Migración nueva `plataforma/red/db/migraciones/0003-…sql` (las aplicadas no se editan) que otorga a `crm_app`, con `plataforma.otorgar_a_app` (`plataforma/db/src/otorgamientos.ts`, que además da USAGE sobre el esquema), **solo** `select` sobre las siete tablas que hoy leen la API y los módulos: `lineas`, `ramales`, `ejes`, `puntos_fijos`, `calibracion`, `estaciones` y `km_de_estaciones`. Nada de `insert`, `update` ni `delete`, ni `otorgar_por_defecto_a_app` en el esquema (ADR 0011: una tabla nueva de la red no queda abierta a la aplicación sin que su migración lo diga).
- **Por qué solo lectura.** Las escrituras de la red (`darDeAltaRamal`, `registrarEje`, `registrarPuntoFijo`, `registrarEstacion` y las bajas de `plataforma/red/src/escritura.ts`; las usan `modulos/red-ferroviaria/src/aplicacion/listados.ts` línea 206, `eje.ts` líneas 74 y 83 y `puntos.ts` línea 59) no tienen hoy ninguna ruta de la API: `modulos/red-ferroviaria` solo monta `GET`. La tarea que monte una de esas escrituras en la API abre la tarea de `plataforma/red` con lo que necesite (insert en las tablas, insert en `calibracion` por los triggers `calibrar_eje` y `calibrar_punto_fijo`, que corren con los derechos de quien inserta, y update en las versionadas por `cerrarUltimaVersion`, que además bloquea con `for update`, líneas 72 a 97), con su test. Se anota en `SPEC.md` (o en el comentario de la migración).
- **Funciones.** `red.faja_posgar07` y las de PostGIS en `public` se ejecutan con el `EXECUTE` que PostgreSQL da a `PUBLIC` por omisión; con USAGE en `red` alcanza. El test lo confirma con `kmACoordenada` y `coordenadaAKm` como `crm_app`. Si no alcanzara, se otorga solo `execute` sobre esa función con `otorgar_ejecucion_a_app` y se anota en Notas.
- Tests de integración en `plataforma/red/src/` (archivo nuevo, por ejemplo `permisos.test.ts`), con REQ-PLA-007 en el título, contra una base migrada como `crm_migrador` (`base.migrar()` de `@crm/db/pruebas`, `plataforma/db/src/pruebas.ts`) con los datos sembrados con la credencial dueña, y leyendo con la credencial de la aplicación (`base.dbApp` o `base.poolApp`):
  - como `crm_app`, `exigirRamal`, `kmACoordenada`, `coordenadaAKm`, y `tramoEntre` (que también lee `estaciones` y `km_de_estaciones`) responden lo mismo que con la credencial dueña;
  - como `crm_app`, `insert`, `update`, `delete` y `truncate` sobre cada una de las siete tablas fallan con permiso denegado (`42501`), y `darDeAltaRamal` dentro de `enTransaccion` también;
  - el catálogo confirma que no tiene más de lo necesario: `has_schema_privilege('crm_app', 'red', 'USAGE')` verdadero y `CREATE` falso; para cada tabla, `SELECT` verdadero e `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES` y `TRIGGER` falsos; ningún privilegio sobre las secuencias identity del esquema y ninguna fila de `pg_default_acl` para `red`.
- Los tests existentes de `plataforma/red` (que migran con la credencial dueña) siguen pasando sin cambios.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #236 (T1-61), sesión del 2026-12-09: el crítico de `eventos` confirmado y el pedido de revisar los demás esquemas de la plataforma.
- REQ-PLA-007 (`plan/requisitos/PLA.md`); ADR 0009 §1 (la red es de la plataforma); ADR 0011 (roles de base separados: `crm_app` solo con lo que cada migración le otorga).
- Verificado contra `origin/desarrollo` (`a43ebf2`): `plataforma/red/db/migraciones/` (dos migraciones, sin grants), `plataforma/red/src/ubicacion.ts` (lecturas, líneas 77 a 230), `plataforma/red/src/escritura.ts` (escrituras, líneas 72 a 310), `plataforma/db/src/otorgamientos.ts` (líneas 1 a 55), los usos citados arriba en `modulos/acceso`, `ambiente`, `bienes`, `peaje` y `red-ferroviaria`, y T1-02 (Notas).

## Notas

- Creada por T1-229 (2026-12-09). **Humana** (opción conservadora, como T1-227): toca los permisos de la base de la aplicación (ADR 0011) en la plataforma de la que leen todos los módulos.
- Las tareas de los módulos que pasan sus tests de rutas a la credencial de la aplicación y leen la red (T1-232 acceso, T1-233 ambiente, T1-234 bienes y T1-236 peaje) dependen de esta solo en orden: no usan nada que esta tarea defina más allá de la migración integrada (los privilegios ya están fijados acá), así que siguen siendo automáticas.
