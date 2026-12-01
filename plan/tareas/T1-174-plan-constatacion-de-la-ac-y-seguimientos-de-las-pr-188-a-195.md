---
id: T1-174
titulo: Plan: constatación de la AC en el ADR 0017 y seguimientos de las PR 188 a 195
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan la constatación de la AC en el reclamo de la AC (hallazgo sobre la PR #173, T1-77, abierta) como extensión del ADR 0017, y los seguimientos de las tandas que integraron las PR #188 (T1-120), #189 (T1-145), #191 (T1-156), #193 (T1-173) y #194 (T1-163) y soltaron para revisión humana las #190 (T1-152), #192 (T1-103) y #195 (T1-166).

## Criterio de aceptación

- ADR [0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md): sección «Extensión: la constatación de la AC en el reclamo». Con la opción A ya decidida, el estado constatado lo sigue cargando quien se beneficia del escudo del contrato 9.6.7 (concesionario o subcontratista con escritura; `cnrt` es solo lectura), sin acta ni registro de quién constató; las opciones A a D aplicadas a la constatación. Sigue en `Propuesta`, sin recomendación; suma T1-175 a lo que bloquea.
- Tareas nuevas:
  - T1-175 (`modulos/bienes`, humana, bloqueada por el ADR 0017; depende de T1-77): la constatación de la AC en el reclamo con prueba (quién constató, acta o acuse); un estado constatado cargado por un rol del concesionario no da `no_sancionable`. Hermana de T1-167.
  - T1-176 (`plataforma/ui`, automática): el reloj de plazo dice «por vencer» en palabras (WCAG 1.4.1; origen #191).
  - T1-177 (`apps/worker`, automática; depende de T1-142): el plazo y el aviso de la remisión del registro semestral salen de la configuración (origen #189).
  - T1-178 (`modulos/sucesos`, automática): `""`, `0` y `false` en conductor y jefe de tren con un comportamiento explícito y testeado (coerción de ajv; origen #193).
  - T1-179 (`modulos/ambiente`, automática): el filtro de pedidos vencidos lee plazos y página en una misma foto de la base (origen #194).
  - T1-180 (`modulos/exportacion`, humana; depende de T1-166, con la PR #195 abierta): test del mensaje de la migración `0003` ante filas que no cumplen.
- `plan/decisiones.md`, «Pendientes de revisar»: `.env.example` no documenta las `CONCESION_*` (archivo de control, para una persona) y Fastify descarta las propiedades extra (`removeAdditional`) en vez de responder 400 (cambiarlo sería un ADR).
- Ninguna tarea automática depende de una humana (T0-30 inst. 9, ADR 0012).
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisión de la PR #173 (T1-77): rama `tarea/T1-77`, `modulos/bienes/src/aplicacion/reclamos.ts` (líneas 213 a 246) y `src/dominio/lineaDeBase.ts`.
- Seguimientos de las tandas del 2026-12-01 (PR #188 a #195), verificados contra `origin/desarrollo` (y `origin/tarea/T1-166` para la migración `0003`).
- `CLAUDE.md`; `plan/decisiones.md`; ADR 0012 y 0017; contrato 9.6.7.

## Notas

- Creada el 2026-12-01; `hecha` al integrarse.
- T1-180 es humana porque depende de T1-166 (humana, PR #195 abierta) y todo `modulos/exportacion` lo integra una persona. T1-175 es humana y bloqueada como T1-167.
- T1-177 depende de T1-142 (automática, `lista`), que cambia el plazo por omisión a 15 días hábiles: la configuración se lee con la forma que deje esa tarea. La API tampoco expone `registroSemestral`; queda anotado en las Notas de T1-177 para una tarea de `apps/api` si se quiere.
- Del seguimiento de la tanda de las #188 a #191 «`tareas.mjs --orquestador` no ofreció T1-173 estando lista»: es de `herramientas/` (archivo de control), no se carga como tarea.
- Verificaciones: la coerción de `""`, `0` y `false` a `null` se comprobó con el Fastify del repo y un esquema `["object", "null"]`; `.env.example` no tiene ninguna `CONCESION_*` (la API y el worker exigen `CONCESION_EMPRESA`, `CONCESION_TOMA_DE_POSESION` y `CONCESION_FIN` en producción).
