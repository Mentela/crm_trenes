---
id: T1-60
titulo: API: punto de composición y montaje de red ferroviaria, sucesos, bienes, ambiente, peaje y acceso
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-04, T1-22, T1-42, T1-46, T1-58, T1-59]
requisitos: []
requiere_humano: false
---

## Objetivo

Crear `apps/api/src/composicion.ts` (ADR 0009 §2) y montar los módulos de la etapa 1 que no requieren a una persona: arma `crearConsultasDeRed()` y se lo pasa a las fábricas de sucesos y bienes. Los módulos se montan una vez; sus tareas siguientes solo suman rutas al plugin.

## Criterio de aceptación

- `composicion.ts` es el único lugar que arma dependencias entre módulos; `registro.ts` usa las fábricas de cada módulo.
- Tests de arranque: cada plugin queda registrado bajo su prefijo, toda ruta declara `config.permiso` y el OpenAPI incluye las rutas de los módulos.
- Ningún módulo recibe la implementación de otro módulo salvo por el puerto inyectado (revisión de imports).

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2
- `apps/api/src/registro.ts`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Plan (variante autónoma de `delta4c-dev:feature`, tamaño mediano): 1) tests de configuración de los módulos y de composición (prefijos, permisos, OpenAPI, imports) contra la base real; 2) `configuracionDeLosModulos.ts`, `registro.ts` con fábricas y `composicion.ts`; 3) `iniciarApi({ componer })` y `servidor.ts`; 4) `pnpm verificar`, revisión y PR.
- Hecho:
  - `apps/api/src/registro.ts`: cada módulo con nombre, prefijo (`/red`, `/sucesos`, `/bienes`, `/ambiente`, `/peaje`, `/acceso`) y la fábrica de su `http/`, que elige qué puertos recibe. Solo importa `/http` y tipos de `/contratos`.
  - `apps/api/src/composicion.ts`: único lugar que importa una implementación (`@crm/red-ferroviaria/consultas`). Arma `crearConsultasDeRed()` (una sola instancia, para sucesos y bienes), el almacén, la concesión y un `Kysely` tipado por módulo sobre el pool de la API. `montarBajoSuPrefijo` encapsula cada plugin con un hook `onRoute` que no deja arrancar la API si una ruta queda fuera del prefijo de su módulo.
  - `apps/api/src/configuracionDeLosModulos.ts`: `CONCESION_EMPRESA`, `CONCESION_TOMA_DE_POSESION` (ISO 8601 con zona), `CONCESION_FIN` (AAAA-MM-DD) y las `ARCHIVOS_*` de `@crm/archivos`. Obligatorias en producción (concesión y `ARCHIVOS_S3_BUCKET`); en desarrollo, la concesión de ejemplo de los tests de los módulos y el MinIO de `pnpm infra --profile archivos`. `servidor.ts` nombra juntos los problemas de las dos configuraciones.
  - `iniciarApi` suma la opción `componer(pool)`; `servidor.ts` la usa con `componerModulos`.
  - Tests: `composicion.test.ts` (registro de los seis módulos, prefijos, `config.permiso` con recurso del módulo, OpenAPI válido con las rutas de los módulos, rutas atendiendo contra la base, bienes con la implementación real de `ConsultasDeRed` rechazando un km fuera del anexo I, revisión de imports), `configuracionDeLosModulos.test.ts` y dos casos nuevos en `arranque.test.ts` (proceso real publica las rutas de los módulos; en producción nombra las variables nuevas que faltan).
  - `arranque.test.ts`, caso REQ-PLA-003 del proceso en producción: se le agregaron al entorno del proceso las variables que ahora son obligatorias en producción. No afloja nada: sin ellas el proceso sale por configuración antes de mirar la base, que es lo que el caso prueba; sus asserts quedan iguales.
- Pendiente fuera del alcance (otros archivos o tareas):
  - `.env.example` (raíz, archivo de control): sumar `CONCESION_EMPRESA`, `CONCESION_TOMA_DE_POSESION`, `CONCESION_FIN` y las `ARCHIVOS_S3_*` (hoy trae `S3_*`, que nadie lee).
  - El bucket de evidencias no se prepara al arrancar (la API arranca aunque S3 no responda): en desarrollo hay que levantar `--profile archivos` y crear el bucket con bloqueo (`almacen.prepararBucket()`) antes de subir fotos de ambiente; en producción es un paso del despliegue.
  - Sucesos usa `calendarioAdministrativo()` con los feriados nacionales y sin asuetos cargados: la carga anual de asuetos queda para cuando exista de dónde leerla.
  - T1-62 (worker) necesita la misma configuración de la concesión; hoy vive en `apps/api`.
