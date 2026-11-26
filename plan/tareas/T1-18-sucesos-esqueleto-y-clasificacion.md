---
id: T1-18
titulo: Sucesos: esqueleto y SPEC.md, dominio de clasificación, once datos y derivación de avisos
etapa: 1
modulo: modulos/sucesos
estado: lista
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
