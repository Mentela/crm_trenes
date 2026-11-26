---
id: T1-02
titulo: Red ferroviaria: esqueleto y SPEC.md, tramos con su origen en el anexo I y alcance de la concesión
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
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
