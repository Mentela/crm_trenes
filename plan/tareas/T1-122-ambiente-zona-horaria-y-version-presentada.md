---
id: T1-122
titulo: Ambiente: zona horaria dentro de rango y la base exige la versión presentada para el acto de la AC
etapa: 1
modulo: modulos/ambiente
estado: hecha
depende: [T1-95]
requisitos: []
requiere_humano: false
---

## Objetivo

Seguimientos de la revisión de la PR #138 (T1-95).

## Criterio de aceptación

- La zona horaria de una fecha de presentación se acepta solo entre -12:00 y +14:00, mirando el signo. Hoy `presentaciones.ts` acepta -13:00 y -14:00. Tests con -12:00, +14:00, -13:00 y +15:00.
- Los triggers de la migración 0013, o una migración nueva, exigen que la versión esté `presentada` para registrar un acto de la AC y para fijar `presentada_en`. Test con SQL directo que intenta saltearlo.

## Fuentes

- Revisión de la PR #138 (sesión de revisión, 2026-11-30).

## Notas

- Creada por T1-119 (2026-11-30).
- Plan (2026-11-30): (1) tests que fallan: zonas -12:00, +14:00, -13:00, -14:00, +15:00 en `dominio/presentaciones.test.ts`, y SQL directo en `db/estadosDeVersiones.test.ts` que registra la presentación sin pasar la versión a «presentada» e intenta resolverla o fijarle la fecha; (2) arreglo del signo en `instanteValido`; (3) migración 0014 sin tocar la 0013 (las migraciones aplicadas no se editan).
- Hecho: `dominio/presentaciones.ts` toma el signo de la zona y acepta solo de -12:00 a +14:00. Migración `0014-la-version-presentada-ante-la-ac.sql`: `acto_sobre_lo_presentado` exige además que la versión haya pasado a «presentada» (una ya resuelta también pasó; un segundo acto lo sigue rechazando la unicidad de 0003 con 23505, como pide `db/versiones.test.ts`), y el trigger nuevo `version_fecha_al_presentar` deja fijar `presentada_en` solo en el paso congelada → presentada, que además la exige. Que la fecha no cambie una vez fijada ya lo hacía `presentacion_unica` (0011); se sumó un test de regresión.
- Verificación: `pnpm verificar` en verde (356 archivos, 3404 tests) contra la base `crm_t1_122`. Sin pantallas, sin e2e.
- Revisión: sin herramienta de subagentes en esta sesión, la revisión de `revision/SKILL.md` se hizo con el rol `revisor-codigo` en esta misma sesión (sin hallazgos críticos ni altos); conviene que la PR la mire un revisor independiente.
