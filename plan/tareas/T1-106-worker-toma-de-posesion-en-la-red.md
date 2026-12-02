---
id: T1-106
titulo: Worker: la red ferroviaria del worker recibe la toma de posesión, igual que la API
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-99, T1-41]
requisitos: []
requiere_humano: false
---

## Objetivo

Que `apps/worker/src/composicion.ts` arme `crearConsultasDeRed({ tomaDePosesion, empresaConcesionaria })` con la configuración de la concesión, como hace la API desde T1-99. Hoy el worker pasa solo la empresa y su ficha de ubicación devuelve `meta: null`.

## Criterio de aceptación

- La composición del worker pasa `tomaDePosesion` como fecha civil `AAAA-MM-DD`, tomada de la misma configuración que la API (`CONCESION_TOMA_DE_POSESION` o la que use `configuracionDeLosModulos`).
- Test del lado del worker: con la toma de posesión configurada, la ficha de un km con clase exigida devuelve `meta` distinta de null pasada la TdP.
- Si la variable no está en `infra/`, no se toca `infra/` (es archivo de control): se anota en Notas para una persona.

## Fuentes

- T1-99 (Notas, «Seguimiento… para otra tarea de `apps/worker`»).

## Notas

- Creada por T1-104 (2026-11-30).
- Depende de T1-41 (revisión de la PR #126): las dos cambian `apps/worker/src/composicion.test.ts` y, sin orden, la segunda chocaría con la primera.
- Hecha (T1-106, 2026-12-01). Plan: 1) test del worker que falla; 2) `componerModulos` pasa la TdP; 3) `pnpm verificar`.
  - `apps/worker/src/composicion.ts`: arma `crearConsultasDeRed({ tomaDePosesion, empresaConcesionaria })` con
    `fechaCivilDeLaTomaDePosesion(configuracion.concesion.tomaDePosesion)` (fecha civil en America/Argentina/Buenos_Aires,
    técnico 26.2.6) y la empresa. La conversión se repite de `apps/api/src/composicion.ts` porque una app no importa a la
    otra (ADR 0001); si se quiere una sola, tendría que vivir en una plataforma común (otra tarea).
  - `apps/worker/src/redFerroviaria.test.ts`: contra una base efímera migrada, la ficha de un km con clase exigida da la
    recibida hasta el 30/12/2026 y la exigida desde el 31/12/2026 con TdP `2024-12-31T22:00:00-03:00` (a las 22 h en
    Argentina, ya 1/1 en UTC); el responsable por defecto es la empresa configurada; la fecha civil no es la de UTC; y
    las dos composiciones pasan la misma expresión de TdP. No hay requisito REQ asociado (`requisitos: []`).
  - La configuración es la misma variable que lee la API (`CONCESION_TOMA_DE_POSESION`, en
    `apps/worker/src/configuracionDeLosModulos.ts`). **Para una persona:** la variable no figura en `infra/` (ni las
    demás `CONCESION_*`); no se tocó por ser archivo de control.
  - Revisión: el entorno no tenía herramienta de subagentes; se aplicó el rol `revisor-codigo` sobre el diff sin
    hallazgos que rompan correctitud.
  - `pnpm verificar`: 367 archivos, 3496 tests en verde. Una corrida previa falló por el reinicio del Postgres compartido
    y otra por `worker.test.ts` («una señal en medio del arranque…», una conexión de más bajo carga 42); ese test pasa
    3/3 solo y en la corrida final, y no lo toca este cambio.
