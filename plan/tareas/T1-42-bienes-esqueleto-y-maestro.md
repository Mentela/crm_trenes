---
id: T1-42
titulo: Bienes: esqueleto y SPEC.md, maestro con las cinco clases, versiones y alcance del anexo I por ConsultasDeRed
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-04]
requisitos: [REQ-BIE-001, REQ-BIE-008]
requiere_humano: false
---

## Objetivo

Crear `modulos/bienes` con el maestro de bienes versionado y su alta, que rechaza un bien fuera del anexo I según el puerto `ConsultasDeRed` (ADR 0009). Incluye las rutas del alta y la consulta.

## Criterio de aceptación

- Crea `modulos/bienes` con `package.json` (`@crm/bienes`, script `typecheck`), `SPEC.md` y las carpetas `src/dominio`, `src/aplicacion`, `src/http`, `src/db`, `src/web` y `src/contratos.ts`. El `SPEC.md` lista los eventos que publica el módulo con su nombre, versión y forma (los suscriptores de otros módulos los validan por nombre con su propio esquema, ADR 0009 §3).
- Exporta desde `src/http/index.ts` una fábrica que devuelve el plugin de Fastify del módulo (sin rutas todavía o con las de esta tarea) y desde `src/worker.ts` las listas `suscriptores` y `tareas` (vacías si todavía no hay), para que `apps/api` y `apps/worker` lo monten una sola vez y las tareas siguientes solo sumen.
- Como el módulo tiene `src/web`: `tsconfig.json` con DOM, `jsx` y la declaración de los imports `*.css`, y `react`, `react-dom` y `@tanstack/react-query` como `peerDependencies` con la misma versión que `apps/web` (ADR 0010).
- La migración del esquema rechaza el DELETE en las tablas de registros (trigger) y cada registro lleva su fecha de conservación cuando el requisito la pide.
- El alta rechaza un bien sin clase (una de las cinco), línea, tipo y ubicación (ramal y km, o coordenadas para inmuebles; vehículos y máquinas por línea).
- Cada cambio crea una versión con autor y fecha y el inventario se reconstruye tal como estaba en cualquier fecha pasada.
- La fábrica del módulo recibe `{ consultasDeRed }`; un bien en un tramo fuera del anexo I se rechaza salvo que tenga registrado un acto de afectación del Concedente (tests con implementación en memoria del puerto).
- Rutas de alta, edición y consulta a una fecha con `config.permiso` y OpenAPI.
- Pasa REQ-BIE-001 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-BIE-008 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-45.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md)
- [plan/requisitos/BIE.md](../requisitos/BIE.md)
- Contrato 1.1.1.20, 1.1.1.21, 1.1.1.73, 1.1.1.78 y 6.2.1; circular 5, consulta 62

## Notas

- Creada por T0-30 (planificación de la etapa 1).
