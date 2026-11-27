---
id: T1-46
titulo: Ambiente: esqueleto y SPEC.md, puntos y pasivos de la línea de base con fotos, huella y hora de captura
etapa: 1
modulo: modulos/ambiente
estado: hecha
depende: [T1-01]
requisitos: [REQ-AMB-001, REQ-AMB-002, REQ-AMB-021]
requiere_humano: false
---

## Objetivo

Crear `modulos/ambiente` con los puntos y pasivos de la línea de base, cada uno con sus fotos en `@crm/archivos`. Las coordenadas salen de `plataforma/red` en la faja POSGAR 07 que corresponda (T1-01).

## Criterio de aceptación

- Crea `modulos/ambiente` con `package.json` (`@crm/ambiente`, script `typecheck`), `SPEC.md` y las carpetas `src/dominio`, `src/aplicacion`, `src/http`, `src/db`, `src/web` y `src/contratos.ts`. El `SPEC.md` lista los eventos que publica el módulo con su nombre, versión y forma (los suscriptores de otros módulos los validan por nombre con su propio esquema, ADR 0009 §3).
- Exporta desde `src/http/index.ts` una fábrica que devuelve el plugin de Fastify del módulo (sin rutas todavía o con las de esta tarea) y desde `src/worker.ts` las listas `suscriptores` y `tareas` (vacías si todavía no hay), para que `apps/api` y `apps/worker` lo monten una sola vez y las tareas siguientes solo sumen.
- Como el módulo tiene `src/web`: `tsconfig.json` con DOM, `jsx` y la declaración de los imports `*.css`, y `react`, `react-dom` y `@tanstack/react-query` como `peerDependencies` con la misma versión que `apps/web` (ADR 0010).
- La migración del esquema rechaza el DELETE en las tablas de registros (trigger) y cada registro lleva su fecha de conservación cuando el requisito la pide.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2).
- Cada punto tiene línea, ramal y km, coordenadas POSGAR 07, descripción y al menos una foto con huella SHA-256; la fecha, hora y posición de captura salen del archivo o del dispositivo, no de la carga; un punto sin foto no entra; una foto tomada después de la TdP no respalda el estado previo.
- Cada pasivo tiene tipo de un catálogo cerrado (otro, con descripción obligatoria), ramal y km de inicio y fin, extensión estimada y fotos con huella.
- La base rechaza el DELETE y cada registro lleva su fecha de conservación (fin de la concesión más 10 años).
- Rutas de alta y consulta con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el punto o el pasivo y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar el punto o el pasivo.
- Pasa REQ-AMB-001 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-AMB-002 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-47.
- Deja REQ-AMB-021 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-54.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Contrato 19.4.1 a 19.4.3 y 24.3.3; circular 5, consulta 68
- `plataforma/archivos`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.

### Plan (agente, modo autónomo)

1. Esqueleto como `modulos/sucesos`: `package.json` (`@crm/ambiente`, `typecheck`, peers de React y TanStack Query iguales a `apps/web`), `tsconfig.json` con DOM y `jsx`, `src/css.d.ts`, `SPEC.md`, `src/worker.ts` y `src/web/index.ts` vacíos.
2. Dominio puro con tests: lectura del EXIF de un JPEG (fecha original, desfase y GPS), regla de captura (archivo primero, dispositivo después, nunca la hora de carga), reglas de punto y pasivo (catálogo cerrado, «otro» con descripción, foto obligatoria, foto en la TdP o después rechazada, relevamiento anterior a la TdP) y fecha de conservación.
3. Migraciones: `0001-inalterabilidad.sql` (`ambiente.rechazar_borrado()`) y `0002-linea-de-base.sql` (puntos, pasivos y fotos con `empresa_id`, `linea`, `ramal`, índices, `conservar_hasta`, triggers de DELETE/TRUNCATE, `empresa_id` inmutable, fotos sin UPDATE y grants a `crm_app`).
4. Casos de uso (alta, lectura, listado, edición) con `exigir`/`filtroDeAlcance`, fotos al almacén antes de la transacción, auditoría y outbox en la transacción.
5. Rutas con `config.permiso`, esquemas JSON y OpenAPI; tests de integración con PostgreSQL + PostGIS y MinIO reales.

### Hecho

- `modulos/ambiente` con `SPEC.md` (rutas, datos y los cuatro eventos con nombre, versión y forma), `crearPluginDeAmbiente({ db, almacen, concesion })` en `src/http/index.ts` y `suscriptores`/`tareas` vacíos en `src/worker.ts`.
- Rutas `GET`/`POST /ambiente/linea-de-base/puntos`, `GET`/`PATCH /ambiente/linea-de-base/puntos/:id` y las mismas para `pasivos`. Las fotos van en base64 en el JSON (hasta 20, JPEG o PNG) y se suben a `@crm/archivos` antes de abrir la transacción (nada de terceros dentro). Coordenadas POSGAR 07 derivadas de `@crm/red` a la fecha del relevamiento; un ramal sin eje, de otra línea o un km fuera del eje no entran (422).
- Supuestos: sin `OffsetTimeOriginal` en el EXIF se toma la hora argentina (UTC−3); la TdP y el fin de la concesión los inyecta la app (`concesion`), como pide T1-47 para el reloj de la TdP. La edición no toca las fotos (son evidencia; la base rechaza su UPDATE).
- Tests: dominio (`exif.test.ts`, `lineaDeBase.test.ts`), esquema (`db/migraciones.test.ts`), contratos (`contratos.test.ts`), montaje (`http/plugin.test.ts`) e integración de las rutas (`http/lineaDeBase.test.ts`, con usuario de otra empresa, subcontratista de un ramal, CNRT, 409 por versión vieja y mover a un ramal fuera del alcance).
- REQ-AMB-001 pasa a `hecho`; REQ-AMB-002 y REQ-AMB-021 quedan `en-curso` con tests que los nombran.
- Fuera de alcance de esta tarea (otro módulo o archivos de control): montar el plugin en `apps/api/src/registro.ts`/`composicion.ts` (con el almacén y las fechas de la concesión desde la configuración) y las listas en `apps/worker/src/registro.ts`. Hace falta una tarea para eso. También: `plataforma/red` no expone una consulta de «línea de un ramal», así que `aplicacion/comun.ts` lee `red.ramales` directo (es un esquema de plataforma, no de otro módulo).
