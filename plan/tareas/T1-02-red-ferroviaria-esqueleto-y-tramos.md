---
id: T1-02
titulo: Red ferroviaria: esqueleto y SPEC.md, tramos con su origen en el anexo I y alcance de la concesión
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-01]
requisitos: [REQ-RED-001]
requiere_humano: false
---

## Objetivo

Crear el módulo `modulos/red-ferroviaria` (paquete `@crm/red-ferroviaria`, esquema `red_ferroviaria`, ADR 0009) con su primer dato: el tramo concesionado de un ramal, con el origen que lo respalda (línea, página y fila del anexo I, o acto de afectación con fecha) y su vigencia. Los ramales y su eje siguen en `plataforma/red`, que el caso de uso usa dentro de su transacción.

## Criterio de aceptación

- Crea `modulos/red-ferroviaria` con `package.json` (`@crm/red-ferroviaria`, script `typecheck`), `SPEC.md` y las carpetas `src/dominio`, `src/aplicacion`, `src/http`, `src/db`, `src/web` y `src/contratos.ts`. El `SPEC.md` lista los eventos que publica el módulo con su nombre, versión y forma (los suscriptores de otros módulos los validan por nombre con su propio esquema, ADR 0009 §3).
- Exporta desde `src/http/index.ts` una fábrica que devuelve el plugin de Fastify del módulo (sin rutas todavía o con las de esta tarea) y desde `src/worker.ts` las listas `suscriptores` y `tareas` (vacías si todavía no hay), para que `apps/api` y `apps/worker` lo monten una sola vez y las tareas siguientes solo sumen.
- Como el módulo tiene `src/web`: `tsconfig.json` con DOM, `jsx` y la declaración de los imports `*.css`, y `react`, `react-dom` y `@tanstack/react-query` como `peerDependencies` con la misma versión que `apps/web` (ADR 0010).
- La migración del esquema rechaza el DELETE en las tablas de registros (trigger) y cada registro lleva su fecha de conservación cuando el requisito la pide.
- El alta de un tramo (caso de uso en `src/aplicacion/`, con auditoría y evento en la misma transacción) rechaza un tramo sin origen y uno que se superpone con otro vigente del mismo ramal.
- Dados un ramal, un km y una fecha, el dominio dice si la ubicación cae en un tramo concesionado vigente o queda «fuera de la concesión».
- Esta tarea no agrega rutas HTTP: las del módulo empiezan en T1-15.
- Deja REQ-RED-001 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-04.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md)
- [plan/requisitos/RED.md](../requisitos/RED.md)
- PBCP de cada línea, anexo 1 («Ramales objeto de la Concesión»)
- C:/Users/loren/Proyectos/demo_trenes/domain/km.ts

## Notas

- Creada por T0-30 (planificación de la etapa 1).

### Plan (T1-02, agente autónomo)

1. Esqueleto copiando la forma de `modulos/sucesos` (T1-18): `package.json` con entradas `./contratos`, `./http`, `./worker`, `./web`, `./migraciones`; `tsconfig.json` con DOM y `jsx`; `src/css.d.ts`; `SPEC.md` con el evento `red-ferroviaria.tramo-registrado` v1. Tests: `contratos.test.ts` (nombre válido y documentado) y `http/plugin.test.ts` (plugin sin rutas, listas del worker vacías).
2. Migraciones: `0001-inalterabilidad.sql` (`red_ferroviaria.rechazar_borrado()` para DELETE y TRUNCATE) y `0002-tramos.sql` (tabla `tramos` con origen del anexo I o acto de afectación, vigencia, chequeos de origen en la base, exclusión por ramal + km + vigencia con `btree_gist`, historia que no se pisa y otorgamientos a `crm_app` sin DELETE). Test contra una base efímera migrada con todo el monorepo.
3. Dominio puro `src/dominio/tramos.ts`: `validarTramo` (todos los errores juntos, 422), `seSuperponen` y `situacionEnLaConcesion` (ramal, km, fecha → tramo vigente o «fuera de la concesión»). Tests con REQ-RED-001 en el título.
4. Caso de uso `src/aplicacion/tramos.ts`: `registrarTramo` en una transacción que lee la línea del ramal de `plataforma/red`, rechaza sin origen y superpuesto (409, también si lo detecta la exclusión de la base), inserta, audita y publica. Test de integración contra la base real.
5. Sin rutas HTTP ni pantallas (las rutas empiezan en T1-15 y las pantallas en T1-16): no hay e2e en esta tarea.

### Hecho (T1-02)

- `modulos/red-ferroviaria` con `package.json` (`@crm/red-ferroviaria`, `typecheck`, React, React DOM y TanStack Query como `peerDependencies` con las versiones de `apps/web`), `tsconfig.json` con DOM y `jsx`, `src/css.d.ts`, `SPEC.md` (evento `red-ferroviaria.tramo-registrado` v1 con su forma) y las carpetas pedidas. `src/http/index.ts` exporta `crearPluginDeRedFerroviaria(dependencias)` (sin rutas) y `src/worker.ts`, `suscriptores` y `tareas` vacías.
- Migraciones `0001-inalterabilidad.sql` (`rechazar_borrado()` para DELETE y TRUNCATE, `proteger_historia()` para que una versión solo reciba la baja una vez) y `0002-tramos.sql` (origen del anexo I o acto de afectación con chequeo en la base, exclusión por ramal + km + vigencia, otorgamientos a `crm_app` sin DELETE). REQ-RED-001 no pide fecha de conservación propia: el tramo se conserva como todo registro y nunca se borra (anotado en la migración y en SPEC.md).
- Dominio `src/dominio/tramos.ts`: `validarTramo`, `seSuperponen`, `buscarSuperpuesto` y `situacionEnLaConcesion` (ramal, km, fecha → tramo vigente o «fuera de la concesión»).
- Caso de uso `src/aplicacion/tramos.ts`: `registrarTramo` (lee la línea del ramal de `plataforma/red`, rechaza sin origen, con origen de otra línea y superpuesto, también entre altas en paralelo; guarda, audita y publica en una transacción).
- REQ-RED-001 queda en `Estado: en-curso` (lo cierra T1-04). Sin rutas HTTP ni pantallas: no hay e2e en esta tarea.
- Verificación: `pnpm verificar` en verde (113 archivos, 984 tests). Las primeras corridas fallaron por la base compartida con otros agentes («too many clients»; después el PostgreSQL de `pnpm infra` se reinició y quedó en recuperación), en tests de `apps/` y `plataforma/` ajenos a esta tarea; con la base recuperada pasó todo.

### Pendientes fuera del módulo (para otras tareas)

- `crm_app` todavía no tiene USAGE sobre los esquemas `red`, `auditoria` ni `eventos`: el caso de uso funciona con el rol administrador de la base de prueba, pero como `crm_app` falla con «permission denied for schema red». Lo tienen que otorgar las migraciones de cada paquete de la plataforma (ADR 0011; T0-42 para `auditoria`). El test de la aplicación lo deja anotado.
- Montar el plugin en `apps/api` y `suscriptores`/`tareas` en `apps/worker` es de la tarea de cada app.
- La revisión la hizo el mismo agente, sin subagentes revisores independientes (no tenía herramienta para lanzarlos): conviene una revisión humana del caso de uso y de la migración.
