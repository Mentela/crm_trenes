---
id: T1-110
titulo: UI: borrar ramalesPendientes del contexto de alcance, ya reemplazado por el estado de los ramales
etapa: 1
modulo: plataforma/ui
estado: hecha
depende: [T1-63]
requisitos: []
requiere_humano: false
---

## Objetivo

Quitar el campo `ramalesPendientes`, marcado `@deprecated` por T1-98, de `ValorDeAlcance` y de `OpcionesDeAlcance`, una vez que T1-63 migre `apps/web/src/shell/SelectorDeAlcance.tsx` al estado de los ramales (`ramales.estado`).

## Criterio de aceptación

- No queda ningún uso de `ramalesPendientes` en el repo. Los tests de `src/alcance` que lo afirmaban pasan a afirmar `ramales.estado`, sin aflojar lo que fijan.
- Si T1-63 no migró el selector, la tarea queda bloqueada y lo anota.

## Fuentes

- T1-98 (Notas); ADR 0014; revisión de la PR #123.

## Notas

- Creada por T1-104 (2026-11-30).
- Plan (T1-110): 1) cambiar los asserts de `ramalesPendientes` en `src/alcance/alcance.test.ts` y `contexto.test.tsx` por `estadoDeRamales` / `ramales` (rojo: igualdad exacta de `opcionesDeAlcance(SIN_ALCANCE)` y claves del contexto); 2) borrar el campo de `OpcionesDeAlcance`, `opcionesDeAlcance` y `ValorDeAlcance`/`ProveedorAlcance`; 3) `pnpm verificar`.
- Precondición cumplida: T1-63 está `hecha` y `apps/web` ya no lee `ramalesPendientes` (grep sin resultados fuera de `plataforma/ui`).
- Hecho: `OpcionesDeAlcance` queda en `{ opciones }` y `ValorDeAlcance` en `{ opciones, ramales, actual, elegir }`. Equivalencias de los tests: `true` (todos los ramales sin catálogo) → `{ estado: "sin-catalogo" }`; `false` con catálogo listo → `{ estado: "listo" }`; `false` mientras carga o con error → el estado del catálogo (`cargando`/`error`); subcontratista y sin alcance → `sin-catalogo` (el ramal del claim lo sigue fijando el assert de `opciones`). Se suman dos asserts que fijan la forma: `opcionesDeAlcance(SIN_ALCANCE)` es exactamente `{ opciones: [] }` y el contexto expone exactamente esas cuatro claves.
- Quedan menciones históricas de `ramalesPendientes` en el ADR 0014 y en tareas de `plan/` (documentos de decisiones ya tomadas; no son usos en código).
- Revisión: no hubo herramienta de subagentes en la sesión; se aplicó el rol `revisor-codigo` sobre el diff sin problemas (requisito cumplido, sin tests aflojados, sin otros consumidores en `apps/` ni `modulos/`). Sin pantallas tocadas: no corresponde e2e.
- Verificación: `pnpm verificar` en verde (325 archivos de test, 3081 tests).
