---
id: T1-83
titulo: Identidad: interfaz AsignacionesDeRed y alcance por ramal derivado de la red una vez por request
etapa: 1
modulo: plataforma/identidad
estado: hecha
depende: []
requisitos: [REQ-RED-006]
requiere_humano: true
---

## Objetivo

Definir en `@crm/identidad` la interfaz `AsignacionesDeRed` y usarla al armar `usuario.alcance`, para que un subcontratista vea solo los ramales que mantiene u opera (ADR 0009 §4). Toda tarea de `plataforma/identidad` la aprueba una persona.

## Criterio de aceptación

- `AsignacionesDeRed.ramalesAsignados(conexion, { empresa, fecha })` devuelve `{ linea, ramal }[]`; el plugin la recibe por opción y la resuelve una vez por request, de forma asíncrona, para las empresas cuyo alcance por ramal se deriva de la red.
- Solo achica el alcance: nunca suma una empresa ni una línea que el token no tenga; si la consulta falla, el alcance queda vacío (se niega).
- `exigir`, `puede` y `filtroDeAlcance` siguen sincrónicas y puras, y los listados se siguen filtrando en SQL.
- La plataforma no importa ningún módulo (`pnpm limites`).
- Deja REQ-RED-006 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-84.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §4
- [ADR 0004](../../docs/adr/0004-identidad-oidc-keycloak.md)
- `plataforma/identidad/src/plugin.ts` y `permisos.ts`

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.

### Plan

1. Tests de la función pura que achica el alcance (`asignaciones.test.ts`) y del plugin con una implementación en memoria de la interfaz (`plugin.test.ts`), todos con REQ-RED-006 en el título.
2. `src/asignaciones.ts`: interfaz `AsignacionesDeRed`, tipos `Conexion` y `RamalAsignado`, `alcanceSegunRed` (pura) y `ALCANCE_VACIO`.
3. `src/plugin.ts`: opción `asignacionesDeRed` ({ asignaciones, conexion, reloj?, timeoutMs? }), consultada en `onRequest` después de autenticar y comprobar el rol.
4. REQ-RED-006 a `en-curso`; ejemplo del patrón en `docs/arquitectura.md`.

### Qué se hizo (2026-11-27)

- `plataforma/identidad/src/asignaciones.ts` define `AsignacionesDeRed.ramalesAsignados(conexion, { empresa, fecha })` → `{ linea, ramal }[]`. `Conexion` se declara por su forma (`{ getExecutor(): unknown }`), compatible con el `QueryExecutorProvider` de `@crm/red`, para no sumar Kysely como dependencia de identidad (sumarla habría tocado `pnpm-lock.yaml`, que está fuera del alcance de la tarea).
- `alcanceSegunRed` solo achica: un ramal entra si su línea y el ramal ya estaban en el token; las líneas quedan en las de los ramales que entraron; las empresas no se tocan. Sin ramales asignados, el subcontratista no ve ninguno.
- El plugin consulta la red una vez por request en `onRequest` (después de verificar el token y el rol, antes de auditar), con la fecha del reloj inyectado. Si la consulta lanza, no responde en `timeoutMs` (2 s por omisión) o devuelve algo mal formado, el alcance queda vacío (`ALCANCE_VACIO`) y se registra en el log. `exigir`, `puede` y `filtroDeAlcance` no cambiaron: siguen sincrónicas y puras.
- Decisión de alcance de la tarea (no de arquitectura): «las empresas cuyo alcance por ramal se deriva de la red» se identifican por el rol `subcontratista` (contrato 21.1 y 21.2). Si un usuario tiene ese rol y otro, igual se deriva (solo puede achicar). Sin la opción configurada, el alcance es el del token, así `apps/api` sigue funcionando hasta T1-84.
- Pendiente de T1-84: inyectar la implementación de `modulos/red-ferroviaria` en `apps/api/src/app.ts` (opción `asignacionesDeRed` con el `Kysely` de la app) y pasar REQ-RED-006 a `hecho`.
- Revisión: no había herramienta de subagentes en la sesión autónoma; la revisión de código y seguridad se hizo en la misma sesión siguiendo los roles de `revisor-codigo` y `revisor-seguridad`. De ahí salió el tope de espera (una red colgada habría dejado colgadas todas las requests de subcontratistas).
- Verificación: `pnpm verificar` en verde (ver la PR).
