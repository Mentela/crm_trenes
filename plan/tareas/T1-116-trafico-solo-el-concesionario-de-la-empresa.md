---
id: T1-116
titulo: Tráfico: solo el concesionario dueño de la decisión la edita y la comunica, y el rol se controla antes que el cuerpo
etapa: 1
modulo: modulos/trafico
estado: hecha
depende: [T1-92]
requisitos: []
requiere_humano: true
---

## Objetivo

Cerrar dos huecos de `exigirConcesionario` que encontró la revisión de la PR #132 (T1-92). Esta comunicación va ante la autoridad, así que la integra una persona.

## Criterio de aceptación

- `exigirConcesionario` (`src/aplicacion/comun.ts`) exige `usuario.empresa === fila.empresa_id` y rechaza a quien, además de `concesionario`, tenga el rol `subcontratista` u `operador`. Tests HTTP:
  - un concesionario de otra empresa recibe 403;
  - un usuario con `["subcontratista", "concesionario"]` recibe 403.
- En el alta (`decisiones.ts`), un usuario sin permiso recibe 403 antes de que se valide el cuerpo. Si el orden actual es deliberado (la nota de T1-92 lo dice), se deja escrito en Notas por qué, con el artículo o la buena práctica que lo justifica.

## Fuentes

- Revisión de la PR #132 (sesión de revisión, 2026-11-30); REQ-TRA-002.

## Notas

- Creada por T1-115 (2026-11-30).
- Plan (2026-11-30, sesión autónoma): (1) tests HTTP primero en `modulos/trafico/src/http/decisiones.test.ts` (concesionario de otra empresa con la decisión en su alcance; usuario con `subcontratista` u `operador` sumado a `concesionario`; alta sin permiso con cuerpo inválido o malformado); (2) `exigirConcesionario(usuario, empresaDelRecurso)` en `src/aplicacion/comun.ts`; (3) en el alta, `exigirPermisoDeAlta` (alcance y rol) antes de validar, llamado también desde un `preValidation` de la ruta para que vaya antes del esquema de Fastify.
- Hecho: `exigirConcesionario` exige el rol `concesionario`, rechaza a quien además tenga `subcontratista` u `operador` y exige `usuario.empresa === fila.empresa_id` (edición, comunicación antes de subir la constancia y de nuevo dentro de la transacción con la decisión bloqueada). Alta: `exigirPermisoDeAlta` en `src/aplicacion/decisiones.ts` controla alcance (404) y rol (403) antes de la validación del dominio (422) y, vía `preValidation` en `src/http/index.ts`, antes del esquema del cuerpo (400). `SPEC.md` y la descripción OpenAPI del 403 al día. Sin migraciones.
- Orden en el alta: el orden previo (validación → alcance → rol) no era deliberado: la nota de T1-92 solo dice que se mantuvo. Se cambió a alcance → rol → cuerpo (OWASP API Security Top 10 2023, API5 «Broken Function Level Authorization», y contrato 7.2.10.2: quien no puede registrar no aprende qué datos se aceptan). Fuera del alcance sigue siendo 404 aunque el cuerpo esté mal. Queda una excepción propia de Fastify: un `content-type` no soportado o un cuerpo que no es JSON se rechaza al parsear (415/400), antes de `preValidation`; no revela nada del esquema.
- REQ-TRA-002 sigue `en-curso` (lo cierra T1-85); esta tarea no tiene requisitos propios.
- Verificación: `pnpm verificar` en verde (328 archivos, 3105 tests; trazabilidad ok). Una corrida previa falló por la base compartida reiniciada por otro agente (ECONNREFUSED) y otra por `apps/worker/src/worker.test.ts` («una señal en medio del arranque…», conexiones 1 en vez de 0) bajo carga; ese test pasa solo y en la corrida completa siguiente. Sin pantallas: no corresponde e2e.
- Revisión: en esta sesión no había herramienta de subagentes; se revisó el diff siguiendo los roles de `revisor-codigo` y `revisor-seguridad`, sin hallazgos críticos ni altos. A considerar: el 415 de un `content-type` no soportado sale antes del 403 (lo decide Fastify al parsear).
