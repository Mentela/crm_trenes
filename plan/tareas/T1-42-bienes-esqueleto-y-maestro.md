---
id: T1-42
titulo: Bienes: esqueleto y SPEC.md, maestro con las cinco clases, versiones y alcance del anexo I por ConsultasDeRed
etapa: 1
modulo: modulos/bienes
estado: hecha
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
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2).
- El alta rechaza un bien sin clase (una de las cinco), línea, tipo y ubicación (ramal y km, o coordenadas para inmuebles; vehículos y máquinas por línea).
- Cada cambio crea una versión con autor y fecha y el inventario se reconstruye tal como estaba en cualquier fecha pasada.
- La fábrica del módulo recibe `{ consultasDeRed }`; un bien en un tramo fuera del anexo I se rechaza salvo que tenga registrado un acto de afectación del Concedente (tests con implementación en memoria del puerto).
- Rutas de alta, edición y consulta a una fecha con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el bien y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar el bien.
- Pasa REQ-BIE-001 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-BIE-008 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-45.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md)
- [plan/requisitos/BIE.md](../requisitos/BIE.md)
- Contrato 1.1.1.20, 1.1.1.21, 1.1.1.73, 1.1.1.78 y 6.2.1; circular 5, consulta 62

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
- Hecha (agente autónomo, 2026-11-27). Plan seguido: dominio puro con tests → esquema y su test contra la base → casos de uso y rutas con tests de integración (PostgreSQL real, `ConsultasDeRed` en memoria) → SPEC.md → `pnpm verificar`.
  - `modulos/bienes`: `package.json` (`@crm/bienes`, `typecheck`, peers de React y TanStack Query como `apps/web`), `tsconfig.json` con DOM y `jsx`, `src/css.d.ts`, `SPEC.md` con los eventos `bienes.bien-registrado` y `bienes.bien-modificado` (v1), `src/contratos.ts`, `src/http/index.ts` (`crearPluginDeBienes({ db, consultasDeRed, reloj? })`), `src/worker.ts` (`suscriptores` y `tareas` vacías), `src/web/index.ts` (`paginas` vacías) y `src/db/migraciones.ts`.
  - Migraciones: `0001-inalterabilidad.sql` (`bienes.rechazar_borrado()`) y `0002-maestro-de-bienes.sql` (`bienes.bienes` y `bienes.versiones_bien`, con `empresa_id`, `linea` y `ramal` indexados; una sola versión vigente; una versión solo se cierra una vez; la empresa no cambia; ubicación según el tipo; `crm_app` sin DELETE).
  - Rutas: `GET/POST /bienes/inventario` (listado vigente o a una `fecha`, alta), `GET/PATCH /bienes/inventario/:id` (lectura vigente o a una fecha, edición con `version`) y `GET /bienes/inventario/:id/versiones`.
  - Decisiones dentro de lo que fija la arquitectura: catálogo de tipos con su forma de ubicación y caja de coordenadas de la Argentina continental (interpretación a validar con el asesor, anotada en SPEC.md); el inventario a una fecha es el que estaba al terminar ese día en la Argentina; la consulta al anexo I usa la fecha argentina de hoy; un inmueble ubicado solo por coordenadas o un bien por línea no consultan el anexo I (el puerto no ubica coordenadas). REQ-BIE-001 no pide fecha de conservación: no hay `conservar_hasta`.
  - REQ-BIE-001 pasa a `hecho`; REQ-BIE-008 queda `en-curso` con sus tests (lo cierra T1-45 con la capa geográfica).
  - Pendiente fuera del módulo (otra tarea): montar el plugin en `apps/api/src/registro.ts` con `crearConsultasDeRed()` desde el punto de composición, y los `suscriptores`/`tareas` en `apps/worker/src/registro.ts` (hoy las apps no montan ningún módulo). Los esquemas de la plataforma (`red`, `auditoria`, `eventos`) no otorgan nada a `crm_app`, así que los tests de rutas usan la conexión con privilegios como los demás módulos; lo que `crm_app` puede en `bienes` lo prueba `db/migraciones.test.ts`.
  - Verificación: `pnpm verificar` en verde (174 archivos, 1688 tests; trazabilidad ok). Sin pantallas: no hay e2e.
