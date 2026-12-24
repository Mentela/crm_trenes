---
id: T1-450
titulo: API: la lectura de la marca de la base tiene tope de tiempo
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-386]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Al arrancar, la API lee la marca `datos_de_prueba.marca` sin tope: con la tabla bloqueada o una base que no contesta, el arranque queda esperando sin decir por qué. El worker ya lo resuelve ([T1-386](T1-386-worker-en-produccion-no-arranca-sobre-una-base-sin-la-marca-de-produccion.md)).

## Criterio de aceptación

- La lectura tiene tope al conectar, en la consulta y del lado de la API, con los mismos valores que el worker. Con la tabla bloqueada o una base que no contesta, la API no arranca y sale con error, con test.
- Ese error es distinto del de una marca ausente, pide no crear la marca y no lleva datos de la conexión.
- Las demás reglas de la marca no cambian, y sus tests tampoco.
- `apps/api/README.md` dice que `crm_worker` lee la marca con los permisos de `crm_app`, por ser su miembro, y que el worker aplica las mismas reglas. `pnpm verificar` en verde.

## Fuentes

- Técnico 9.1.4; REQ-PLA-003; ADR 0018.

## Notas

- **Sensible:** arranque de la API en producción. Prioridad media.
- Propuesta en [T1-386](T1-386-worker-en-produccion-no-arranca-sobre-una-base-sin-la-marca-de-produccion.md) (PR #462), 2026-12-24. Que las tres lecturas de la marca (API, worker y eventos) salgan de un mismo lugar toca tres paquetes: queda en el [handoff](../handoff-cierre.md), sección e.
