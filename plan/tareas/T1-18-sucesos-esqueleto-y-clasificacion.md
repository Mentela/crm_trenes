---
id: T1-18
titulo: Sucesos: esqueleto y SPEC.md, dominio de clasificación, once datos y derivación de avisos
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: []
requisitos: [REQ-SUC-001, REQ-SUC-002, REQ-SUC-003, REQ-SUC-026, REQ-SUC-028]
requiere_humano: false
---

## Objetivo

Crear `modulos/sucesos` y migrar de la demo la capa de dominio pura de clasificación: catálogos, tipos, los once datos mínimos del aviso inicial y las reglas que derivan los avisos y los motivos de hecho relevante. Sucesos es el camino crítico de la etapa: esta tarea no espera a ninguna otra.

## Criterio de aceptación

- Crea `modulos/sucesos` con `package.json` (`@crm/sucesos`, script `typecheck`), `SPEC.md` y las carpetas `src/dominio`, `src/aplicacion`, `src/http`, `src/db`, `src/web` y `src/contratos.ts`. El `SPEC.md` lista los eventos que publica el módulo con su nombre, versión y forma (los suscriptores de otros módulos los validan por nombre con su propio esquema, ADR 0009 §3).
- Exporta desde `src/http/index.ts` una fábrica que devuelve el plugin de Fastify del módulo (sin rutas todavía o con las de esta tarea) y desde `src/worker.ts` las listas `suscriptores` y `tareas` (vacías si todavía no hay), para que `apps/api` y `apps/worker` lo monten una sola vez y las tareas siguientes solo sumen.
- Como el módulo tiene `src/web`: `tsconfig.json` con DOM, `jsx` y la declaración de los imports `*.css`, y `react`, `react-dom` y `@tanstack/react-query` como `peerDependencies` con la misma versión que `apps/web` (ADR 0010).
- La migración del esquema rechaza el DELETE en las tablas de registros (trigger) y cada registro lleva su fecha de conservación cuando el requisito la pide.
- El `SPEC.md` documenta al menos `sucesos.suceso_registrado`, `sucesos.suceso_actualizado`, `sucesos.suceso_normalizado` y `sucesos.cruce_irregular_cerrado` (lo publica T1-25 y lo escucha red-ferroviaria en T1-41), sin datos personales reservados.
- El dominio rechaza un suceso sin hora del suceso, hora de conocimiento, ramal o km, y lista los otros datos faltantes de los once; un accidente sin uno de los siete tipos se rechaza; la gravedad usa la escala de SO-001 III.1.3 y III.2; una no conformidad no entra al registro de incidencias y se marca para el SGSO.
- La derivación de avisos sale del tipo, la gravedad, la jurisdicción y de si hay terceros, heridos, personal herido, pérdida de carga u operador (colisión con persona con conductor identificado, tren de pasajeros con su convenio).
- Todo es puro y en `src/dominio/`, con tests que migran los casos de `dominio.test.ts` de la demo.
- Deja REQ-SUC-001 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-22.
- Deja REQ-SUC-002 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-22.
- Deja REQ-SUC-003 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-27.
- Deja REQ-SUC-026 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-73.
- Deja REQ-SUC-028 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-73.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/domain/catalogos.ts
- C:/Users/loren/Proyectos/demo_trenes/domain/tipos.ts
- C:/Users/loren/Proyectos/demo_trenes/domain/reglas.ts
- C:/Users/loren/Proyectos/demo_trenes/domain/dominio.test.ts
- SO-PE-001 V.1.1.1; SO-001 III.1 a III.3; técnico 2.1.1.1 y 2.1.1.9

## Notas

- Creada por T0-30 (planificación de la etapa 1).

### Plan (T1-18, variante autónoma de delta4c-dev:feature)

1. Esqueleto `modulos/sucesos`: `package.json` (`@crm/sucesos`, `typecheck`, entradas `./contratos`, `./http`, `./worker`, `./web`), `tsconfig.json` con DOM, `jsx` y `src/css.d.ts`, React, React DOM y TanStack Query como `peerDependencies` (versiones de `apps/web`), carpetas `src/dominio`, `src/aplicacion`, `src/http`, `src/db`, `src/web` y `src/contratos.ts`.
2. `db/migraciones/0001-inalterabilidad.sql`: funciones de trigger que rechazan DELETE y TRUNCATE para las tablas de registros del esquema; test de integración contra una base efímera (`crearBaseDePrueba`).
3. `src/http/index.ts`: fábrica `crearPluginDeSucesos(dependencias)` sin rutas, con test que la registra en Fastify. `src/worker.ts`: `suscriptores` y `tareas` vacías.
4. Dominio puro con TDD, migrado de la demo (`catalogos.ts`, `tipos.ts`, `reglas.ts`, `dominio.test.ts`):
   - `catalogos.ts`: siete tipos de accidente + incidencia operacional con sus subtipos, escala de gravedad, convenios de pasajeros, destinatarios de avisos.
   - `clasificacion.ts`: clase, tipo cerrado, gravedad coherente con víctimas y heridos, no conformidad y deficiencia de seguridad fuera del registro de incidencias (al SGSO).
   - `avisoInicial.ts`: los once datos mínimos; alta rechazada sin hora del suceso, hora de conocimiento, ramal o km; faltantes listados; «no aplica» con fundamento para poder informar.
   - `derivacion.ts`: avisos por tipo, gravedad, jurisdicción, terceros, heridos, personal herido, pérdida de carga, operador, arrollamiento con conductor identificado (CNRT y ART) y tren de pasajeros con su convenio (CNRT con copia al operador de pasajeros).
   - `hechoRelevante.ts`: motivos de hecho relevante (contrato 24.3.1).
5. `SPEC.md` con los eventos (nombre, versión y forma) y `contratos.ts` con sus tipos.
6. `pnpm verificar` con `DATABASE_URL` de `crm_t1_18`; requisitos en `en-curso`.

### Hecho (T1-18)

- `modulos/sucesos` creado: `package.json` (`@crm/sucesos`, `typecheck`, entradas `./contratos`, `./http`, `./worker`, `./web`, `./migraciones`), `tsconfig.json` con DOM, `jsx` y `src/css.d.ts`, React 19.3.1, React DOM 19.3.1 y TanStack Query 5.108.4 como `peerDependencies` (las de `apps/web`). El lockfile solo suma el importer `modulos/sucesos`.
- `src/http/index.ts`: `crearPluginDeSucesos(dependencias)` devuelve el plugin de Fastify, sin rutas todavía. `src/worker.ts`: `suscriptores` y `tareas` vacías. `src/web/index.ts`: `paginas = definirPaginas([])`. `src/aplicacion/index.ts` y `src/db/esquema.ts` quedan como punto de partida.
- `db/migraciones/0001-inalterabilidad.sql`: `sucesos.rechazar_borrado()`, que cada tabla de registros engancha para DELETE (por fila) y TRUNCATE (por sentencia). Test contra una base efímera (`src/db/migraciones.test.ts`): rechaza los dos, el registro sigue y se puede insertar; la API y el worker descubren la fuente.
- Dominio puro (`src/dominio/`), migrado de la demo con el artículo en cada regla: `catalogos.ts` (siete tipos y la incidencia con sus subtipos, escala de gravedad de SO-001 III.1.3 y III.2, víctimas como fatales y heridos graves o leves, no conformidad y deficiencia de seguridad), `clasificacion.ts` (REQ-SUC-002), `avisoInicial.ts` (once datos, alta con hora del suceso, hora de conocimiento, ramal y km, faltantes, «no aplica» con fundamento; REQ-SUC-001), `derivacion.ts` (REQ-SUC-003, arrollamiento con conductor identificado REQ-SUC-026, tren de pasajeros con su convenio REQ-SUC-028) y `hechoRelevante.ts` (contrato 24.3.1). Los casos de `dominio.test.ts` de la demo que son de esta tarea (derivación del choque en paso a nivel, motivos de hecho relevante, los 11 datos) están migrados; los de feriados, plazos y km son de T1-19 y `plataforma/plazos` y `plataforma/red`.
- `SPEC.md` con los eventos (nombre, versión, forma y reservados) y `src/contratos.ts` con sus tipos; `src/contratos.test.ts` verifica que cada evento tenga nombre válido y esté documentado.
- REQ-SUC-001, 002, 003, 026 y 028 quedan en `en-curso`, con tests que los nombran. Línea nueva en `docs/arquitectura.md` (esqueleto de módulo, inalterabilidad de un esquema de módulo y dominio puro).
- Verificación: `DATABASE_URL=postgres://crm:crm@localhost:5432/crm_t1_18 pnpm verificar` en verde (lint, tipos, límites, trazabilidad y tests con cobertura; dominio del módulo al 100 % de líneas). Sin pantallas: no hay e2e.
- Revisión: sin herramienta de subagentes en esta corrida, la revisión del diff la hizo el mismo agente con la lista de `delta4c-dev:revision`. Corrigió dos cosas: una jurisdicción sin ningún nombre cargado dejaba el aviso a emergencias con jurisdicción vacía, y una fecha inexistente (30 de febrero) pasaba como hora válida.

### Decisiones y avisos para las tareas siguientes

- **Nombres de los eventos con guion, no con guion bajo.** La plataforma solo acepta `<modulo>.<hecho>` en minúsculas y guiones (`tipoValido` de `@crm/eventos`), así que `sucesos.suceso_registrado`, `sucesos.suceso_actualizado`, `sucesos.suceso_normalizado` y `sucesos.cruce_irregular_cerrado` del plan se publican como `sucesos.suceso-registrado`, `sucesos.suceso-actualizado`, `sucesos.suceso-normalizado` y `sucesos.cruce-irregular-cerrado`. T1-41 (red ferroviaria) se tiene que suscribir a `sucesos.cruce-irregular-cerrado`; T1-25, T1-28 y T1-52 citan los nombres con guion bajo y valen los de `SPEC.md`.
- Eventos sumados además de los cuatro pedidos: `sucesos.no-conformidad-registrada` (SGSO, REQ-SUC-002) y `sucesos.arrollamiento-registrado` (abre el seguimiento del conductor en personal, REQ-SUC-026; `conductor` va en `reservados`).
- `EstadoDelSuceso` en `contratos.ts`: `registrado`, `informado`, `normalizado`, `en_investigacion`, `cerrado`. T1-22 lo puede ampliar (sumar un estado no rompe a los suscriptores).
- **Fecha de conservación:** ningún requisito de esta tarea la pide y todavía no hay tablas de registros; la agrega T1-21 (REQ-SUC-016) en cada tabla, que también engancha los triggers de `0001-inalterabilidad.sql`.
- **Montaje fuera del alcance:** `apps/api/src/registro.ts` y `apps/worker/src/registro.ts` no se tocaron (otro paquete). Los montan T1-60 y T1-62 con `crearPluginDeSucesos` de `@crm/sucesos/http` y `suscriptores`/`tareas` de `@crm/sucesos/worker`; las páginas, T1-65 con `paginas` de `@crm/sucesos/web`. El prefijo de las rutas lo decide T1-60 (hoy `apps/api` registra los plugins sin prefijo).
- `TareaDeSucesos` en `src/worker.ts` repite la forma de `TareaProgramada` de `apps/worker/src/tareas.ts` porque un módulo no importa una app; si más módulos la necesitan, conviene moverla a la plataforma (tarea propia).
- Arrollamiento: se toma como colisión con persona (`colision.arrollamiento`, `colision.paso_peatonal`) y los eventos suicidas embestidos por el tren (todos salvo `arrojo`). Es una interpretación a validar con el asesor, como dice REQ-SUC-026.
- Tren de pasajeros: el convenio es una referencia de texto (hay más convenios que los tres del requisito: Córdoba, Salta, Cabred–Rufino); el catálogo lo da acceso abierto o T1-32. El dominio rechaza un tren de pasajeros sin convenio u operador.
- Los tests de los motivos de hecho relevante nombran REQ-SUC-003 (avisos a las autoridades); el reloj del hecho relevante es REQ-SUC-006 (T1-19).
- No se encontraron instrucciones dirigidas al agente en las fuentes, el código ni la demo.
