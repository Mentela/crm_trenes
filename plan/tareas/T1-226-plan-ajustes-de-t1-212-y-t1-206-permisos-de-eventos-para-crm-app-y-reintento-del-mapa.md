---
id: T1-226
titulo: Plan: ajustes de T1-212 y T1-206, permisos de eventos para crm_app y reintento del mapa
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar al plan los pedidos de la sesión de revisión del 2026-12-09, decididos por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación»): dos ajustes de la especificación de T1-212 y uno de T1-206 por la revisión de la PR #235 (T1-224), una tarea nueva de `plataforma/eventos` por lo que reportó la PR #236 (T1-61) y una de `modulos/red-ferroviaria` por la revisión de la PR #239 (T1-169). No toca código.

## Criterio de aceptación

- T1-212 (`plataforma/auditoria`): el tope del 429 se cuenta por `usuario.id` del usuario autenticado (no por IP ni por el cuerpo), con un test en que el actor A sin rol llega al tope y el actor B con el rol `cnrt` sigue recibiendo 200; la cuenta y la auditoría van en la misma transacción, serializada con `pg_advisory_xact_lock` por actor, coherente con el 403 auditado en su propia transacción, con un test de pedidos en paralelo que no pasan el tope. Estado, `depende` y `requiere_humano` sin cambios.
- T1-206 (`modulos/bienes`): un objeto sin el metadato `sha256` (`consultar` lanza `archivo-sin-huella`) deja la foto `fallida`, no `pendiente` para siempre, con su test. Estado, `depende` y `requiere_humano` sin cambios.
- T1-227 (`plataforma/eventos`, humana): `crm_app` con USAGE en el esquema `eventos` e INSERT en `eventos.outbox`, nada más, y un test que publica con la credencial de `crm_app`.
- T1-228 (`modulos/red-ferroviaria`, automática, depende de T1-169): el mapa no reintenta con el mismo `import()` si el error no trae la URL del archivo, y el texto distingue el archivo que no llegó del pintado que falló, con tests de componente.
- `plan/decisiones.md`: cinco filas del 2026-12-09 en «Aceptadas por delegación».
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisiones del 2026-12-09 de las PR #235 (T1-224) y #239 (T1-169); Notas de T1-61 de la PR #236 (`origin/tarea/T1-61`, `c1a97f7`); regla de delegación de Lorenzo (`plan/decisiones.md`).
- Verificado contra `origin/desarrollo` (`8913201`): `plataforma/archivos/src/almacen.ts` (`archivo-sin-huella`, líneas 85 a 91 y 173), `plataforma/identidad/src/permisos.ts` (`Usuario`, línea 90), `plataforma/auditoria/src/auditar.ts` (líneas 40 a 47) y `db/migraciones/0001-registro.sql` (línea 32), `plataforma/eventos/db/migraciones/0001-eventos.sql`, `src/publicar.ts` (líneas 53 a 87) y `plataforma/db/src/otorgamientos.ts`; contra `origin/tarea/T1-169` (`0819ffd`): `modulos/red-ferroviaria/src/web/Mapa.tsx` (líneas 56 a 121) y `MapaReintento.test.tsx`.

## Notas

- Creada el 2026-12-09; `hecha` al integrarse. Rama apilada sobre `tarea/T1-224` (PR #235, todavía sin integrar), que cambia T1-212 y T1-206.
- Ya cubierto, sin duplicar:
  - **T1-212:** el tope ya era «por actor» y contaba los rechazos (T1-224), pero no decía qué es el actor ni cómo se cuenta sin carrera. Se ajusta T1-212; no hay tarea nueva.
  - **T1-206:** el `archivo-sin-huella` de `consultar` caía en «un error del almacén deja la foto `pendiente`». Se ajusta T1-206; no hay tarea nueva.
  - **Permisos de eventos:** T1-02 y T0-41 lo dejaron anotado en sus Notas, pero ninguna tarea de `plan/tareas/` ni fila de `plan/decisiones.md` lo cubría. De ahí T1-227.
  - **Reintento del mapa:** solo T1-169 (que lo introdujo) y T1-170 (e2e) tocan el reintento; ninguna cubre el caso sin URL ni el texto del pintado. De ahí T1-228.
- T1-227 es humana (opción conservadora): permisos de base (ADR 0011) y la cadena de eventos de todos los módulos. T1-228 es automática; su Nota explica por qué, aunque cambie dos tests de T1-169 que fijan el defecto.
- `CONCESION_FIRMA_DEL_CONTRATO` (PR #234, T1-208) en `infra/`, `docker-compose.yml`, `.env.example` y CI: archivos de control, va como nota para Lorenzo en la PR, sin tarea.
- No toca código, archivos de control ni `docs/fuentes/`.
