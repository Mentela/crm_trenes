---
id: T1-231
titulo: Informes, prioridad alta: crm_app registra y lee los informes emitidos con SELECT e INSERT y nada más
etapa: 1
modulo: plataforma/informes
estado: hecha
depende: []
requisitos: [REQ-PLA-009]
requiere_humano: true
---

## Objetivo

Pedido de la sesión de revisión del 2026-12-09, decidido por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Permisos de `crm_app` sobre el esquema `informes`»), a partir de la revisión de la PR #236 (T1-61): el mismo hueco que T1-227 cierra para `eventos` está en `informes`.

La única migración de `plataforma/informes` (`db/migraciones/0001-informes.sql`) no otorga nada a `crm_app`. `crearInformes` (`plataforma/informes/src/informes.ts`, línea 76) lee `informes.emitidos` en `emitir` y `obtener` (líneas 87 y 101) e inserta con `onConflict(...).doNothing()` y `returningAll()` (líneas 138 a 159). La API atiende como `crm_app` (ADR 0011) y `modulos/sucesos` emite el estado de situación con la conexión de la API (`src/aplicacion/tablero.ts`, `informesDe`, líneas 284 a 296, y `emitir`, línea 414; ruta `POST /sucesos/estado-de-situacion`, `src/http/tablero.ts`): en producción falla con «permission denied for schema informes» después de subir el PDF, que queda huérfano. Los tests no lo ven porque migran y atienden con la credencial dueña (`plataforma/informes/src/informes.test.ts`, líneas 38 a 40; `modulos/sucesos/src/entorno.test-utils.ts`, línea 133).

T1-143 ya pedía este grant, pero como un punto más de un cambio de transaccionalidad que espera a T1-144, que a su vez espera a T1-141 (ninguna integrada). El permiso es un fallo de producción independiente de ese cambio, así que se separa acá con prioridad alta y T1-143 lo deja (ver sus Notas).

## Criterio de aceptación

- Migración nueva `plataforma/informes/db/migraciones/0002-…sql` (las aplicadas no se editan) que otorga a `crm_app`, con `plataforma.otorgar_a_app` (`plataforma/db/src/otorgamientos.ts`, que además da USAGE sobre el esquema), **solo** `select` e `insert` sobre `informes.emitidos`: un informe emitido es inalterable (los triggers `emitidos_inalterables` y `emitidos_sin_truncate` de `0001-informes.sql`; arquitectura, «Inalterabilidad»), así que nada de `update`, `delete` ni `otorgar_por_defecto_a_app`. `select` hace falta para la búsqueda por clave, `obtener` y el `returning` del insert.
- Tests de integración en `plataforma/informes/src/` (archivo nuevo, por ejemplo `permisos.test.ts`), con REQ-PLA-009 en el título, contra una base migrada como `crm_migrador` (`base.migrar()` de `@crm/db/pruebas`) y con `crearInformes` sobre la conexión de la aplicación (`base.dbApp`), con el almacén de prueba que ya usa `informes.test.ts`:
  - como `crm_app`, `emitir` registra el informe y devuelve `nuevo: true`; la misma emisión otra vez devuelve el mismo id con `nuevo: false` (la rama del `onConflict` y la relectura también andan con `crm_app`), y `obtener` lo lee;
  - como `crm_app`, `update`, `delete` y `truncate` sobre `informes.emitidos` fallan con permiso denegado (`42501`, antes de llegar a los triggers);
  - el catálogo confirma que no tiene más de lo necesario: `has_schema_privilege('crm_app', 'informes', 'USAGE')` verdadero y `CREATE` falso; sobre `informes.emitidos`, `SELECT` e `INSERT` verdaderos y `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES` y `TRIGGER` falsos; ninguna fila de `pg_default_acl` para `informes`.
- Los tests existentes de `plataforma/informes` siguen pasando sin cambios.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #236 (T1-61), sesión del 2026-12-09.
- REQ-PLA-009 (`plan/requisitos/PLA.md`: informes reproducibles); ADR 0011; T1-143 (criterio del grant, que pasa acá).
- Verificado contra `origin/desarrollo` (`a43ebf2`): `plataforma/informes/db/migraciones/0001-informes.sql` (única, sin grants), `plataforma/informes/src/informes.ts` (líneas 76 a 165), `modulos/sucesos/src/aplicacion/tablero.ts` (líneas 284 a 296 y 410 a 430), `plataforma/db/src/otorgamientos.ts`.

## Notas

- Creada por T1-229 (2026-12-09). **Humana** (opción conservadora, como T1-227 y T1-143): toca los permisos de la base de la aplicación (ADR 0011).
- T1-238 (`modulos/sucesos`, tests de rutas con la credencial de la aplicación) depende de esta por la ruta del estado de situación y por eso es humana (T0-30 inst. 9 y ADR 0012 §1).
- Hecha (2026-12-09). Plan: test de permisos primero (rojo: sin grants, crm_app no ve el esquema), después la migración mínima.
  - `plataforma/informes/db/migraciones/0002-app-registra-y-lee-emitidos.sql`: `plataforma.otorgar_a_app('emitidos', array['select', 'insert'])` (da también USAGE sobre `informes`). Sin `update`, `delete` ni privilegios por defecto.
  - `plataforma/informes/src/permisos.test.ts` (REQ-PLA-009), base migrada con `base.migrar()` y `crearInformes` sobre `base.dbApp`: emitir, reemitir y obtener como crm_app; dos emisiones idénticas en paralelo dejan un solo informe; el `insert … on conflict do nothing returning *` directo como crm_app ante un duplicado devuelve cero filas sin error; `update`, `delete` y `truncate` dan 42501; catálogo (USAGE sí, CREATE no; SELECT e INSERT sí; UPDATE, DELETE, TRUNCATE, REFERENCES y TRIGGER no) y ninguna fila de `pg_default_acl` en `informes`.
  - `informes.test.ts` sin cambios. REQ-PLA-009 ya estaba `hecho`.
  - Verificación: `pnpm verificar` en verde (422 archivos, 4266 tests). Revisión: esta sesión no tiene herramienta de subagentes, así que la hizo el mismo agente siguiendo los roles revisor-codigo y revisor-seguridad; sin hallazgos (el grant es el mínimo que usa `crearInformes`).
  - Fuera de alcance: los tests de `modulos/sucesos` que atienden con la credencial dueña siguen en T1-238.
