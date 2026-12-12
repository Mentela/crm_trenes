---
id: T1-276
titulo: Plan: deuda técnica y ajustes de las PR #269 y #274 a #284
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Cargar en el plan los hallazgos de la revisión de las PR #274 (T1-213), #275 (T1-232), #276 (T1-236), #277 (T1-233), #278 (T1-265), #284 (T1-228) y #269 (T1-84), y la decisión del ADR 0019 (modo degradado del STC, PR #269) en `plan/decisiones.md`:

- en la sección e (Deuda técnica) de `plan/handoff-cierre.md`, los bajos que por el corte de alcance del 2026-12-10 (`plan/decisiones.md`) no abren tarea: no son de seguridad, de datos personales ni de plazos o efectos legales;
- como tareas en `plan/tareas/`, los que tocan auditoría con efecto legal o seguridad y por eso no van a deuda (pedido de la sesión de revisión sobre esta PR): T1-277 (ancla de `verificar.ts`, #274, con el ADR de sal o HMAC) y T1-278 (auditoría de un cambio del modo degradado que falla, #269);
- en `plan/decisiones.md`, la fila del ADR 0019 en «Aceptadas por delegación».

No toca código.

## Criterio de aceptación

- Sección e, filas con fecha 2026-12-10, PR de origen enlazada a su tarea, archivo y línea verificados en la rama de la PR (o en `origin/desarrollo`) y qué hacer:
  - #274: el test de usos del historial no detecta un especificador no literal, `createRequire` ni `import x = require(…)` (rango 66-100 de `historial-usos.test.ts` en la rama de T1-213).
  - #275 y #277 (también #276): los asserts de `42501` que pueden pasar por falta de privilegio y no por la guarda.
  - #278: el `it.each` del 23001 corre solo con la dueña.
  - #284: el e2e de red que falla en escritorio también sobre `origin/desarrollo` (línea del `expect`); el contador `repintados` de `Mapa.tsx` que no vuelve a 0.
  - #269: una ruta nueva de operación sin `linea` que no queda cortada; la evaluación vieja que entra con `enCurso ??=`.
- La fila de `verificar.ts:75-76` (#274) ya no está en la sección e: es T1-277 (humana, escribe el ADR en Propuesta y queda bloqueada), y la fila «El historial no devuelve ninguna huella» de la sección a la enlaza.
- T1-278 (humana, `apps/api`, depende de T1-84): el cambio del modo degradado cuya auditoría falla se vuelve a auditar.
- `plan/decisiones.md`: fila del ADR 0019 (2026-12-10) en «Aceptadas por delegación».
- Después de integrar la #269 y luego esta, ninguna fila del handoff contradice el ADR 0019.
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisión de las PR #274 a #278, #284 y #269 (bajos que van a deuda por el corte de alcance); pedido de la sesión de revisión sobre la PR #280 (esta tarea), 2026-12-10.
- Verificado contra `origin/desarrollo` (`60e196f` y después `3e0a4b1`), `origin/tarea/T1-213` (`23a6f7c`, PR #274), `origin/tarea/T1-232` (`7c63cc7`, PR #275), `origin/tarea/T1-236` (`47e50a2`, PR #276), `origin/tarea/T1-233` (`5aa56c1`, PR #277), `origin/tarea/T1-265` (`6d2fb32`, PR #278), `origin/tarea/T1-228` (`769feb7`, PR #284) y `origin/tarea/T1-84` (`e33c316`, PR #269; ADR 0019 en `docs/adr/0019-modo-degradado-del-stc-en-el-arranque.md`).

## Notas

- Creada el 2026-12-10; `hecha` al integrarse. Los ids T1-276, T1-277 y T1-278 estaban libres en `origin/desarrollo` y en las ramas `origin/tarea/*` (lo más alto era T1-276).
- **Orden de integración:** esta PR (#280) se integra después de la #269. La fila del ADR 0019 en a y la d:312 («Configuración del STC antes del primer arranque») las trae la #269, igual que la corrección de la fila de la sección b «Renovaciones de licencia del STC al reconfigurar» y de la d «Manual del STC y licencia» («El arranque en producción falla con simulador…»): las cuatro remiten al ADR 0019. Esta PR no las toca, para no duplicar ni generar conflicto. La #269 no toca `plan/decisiones.md`: esta PR marca **Superada** por la fila del ADR 0019 la fila del 2026-12-01 «Renovaciones de licencia del STC al reconfigurar la línea» (sección «Aceptadas por delegación»), que decía que el arranque falla con `renovacion-en-otra-configuracion`. Comprobado en un worktree temporal desde `origin/desarrollo`: `git merge --no-commit origin/tarea/T1-84` y después `origin/tarea/T1-276` sin conflictos, y sin filas del handoff que digan que el arranque falla. El criterio de REQ-STC-002 en `plan/requisitos/STC.md` todavía dice que el arranque falla: lo anota la fila de `plan/decisiones.md` («al integrar la #269 hay que reescribir el criterio»), no es de esta tarea.
- `historial-usos.test.ts` (rama T1-213): `esImportDinamico` (líneas 66-73) solo reconoce `import(...)` o `require(...)` con el especificador literal `"@crm/auditoria"` y el identificador `require` escrito tal cual; `espaciosDeNombres` (82-99) solo anota esos y `import * as`. `const p = "@crm/auditoria"; await import(p)`, `createRequire(import.meta.url)("@crm/auditoria")` o `import x = require("@crm/auditoria")` (un `ImportEqualsDeclaration`, no una llamada) entregan el espacio de nombres entero sin que el test lo anote. En `origin/desarrollo` el archivo no tiene esas funciones en ese rango: la cita es de la rama.
- El `42501` está en dos ramas y dos módulos: `modulos/acceso/src/http/versiones.test.ts:216-219` en la rama T1-232 (PR #275; la revisión citaba la 218, que es el `where`) y `modulos/ambiente/src/http/comunicaciones.test.ts:395-399` en la rama T1-233 (PR #277). En la rama T1-236 (PR #276, peaje) no hay un assert así en el diff: `peajeMaximo.test.ts` no espera `42501` y los de `modulos/peaje/src/db/migraciones.test.ts` (79 a 96) no cambian en la PR y ya comparan el mensaje en uno de ellos. Con `entorno.db` pasado a la credencial de la aplicación, una actualización que el rol no tiene otorgada da `42501` (`insufficient_privilege`), el mismo código que levanta la guarda.
- `permisos.test.ts:181-190` (rama T1-265, PR #278): el `it.each` corre las tres sentencias con `base.db`, la dueña.
- `red.spec.ts` (PR #284): en `origin/desarrollo` no hay un `expect` de migas con «Todas las líneas»; el único `expect` con «Todas las líneas» antes de elegir línea en el journey de la línea 62 es el de la línea 71 (`toHaveAccessibleName("Alcance: Todas las líneas Todos los ramales")`), sobre el botón de alcance que en escritorio está en la barra lateral (línea 44). La fila cita la 71. No se pudo reproducir en esta sesión (sin navegadores de Playwright instalados).
- `Mapa.tsx` (rama T1-228, PR #284): `volverAPintar` (línea 118) suma `repintados` y ninguna rama lo vuelve a 0; la línea 125 elige el texto «Lo intentamos de nuevo…» con `repintados > 0`.
- `modoDegradado.ts` (rama T1-84, PR #269): `enCurso ??=` en la línea 219; `invalidado` se baja en la 185, antes de evaluar, así que una carga durante la evaluación vuelve a invalidar y el pedido siguiente reevalúa (se corrige sola, por eso es deuda). La auditoría de un cambio que falla (líneas 187-198: `lineas` se actualiza en la 188 antes de auditar y la 197 solo loguea) no se corrige sola: es T1-278.
- T1-277 y T1-278 son humanas: T1-277 por ser de `plataforma/auditoria`, pedir un ADR y depender de T1-213 (humana); T1-278 porque depende de T1-84, humana y sin integrar, y la instrucción 9 de T0-30 no deja que una tarea automática dependa de una humana; las dos además tocan auditoría con efecto legal.
- `verificar.ts:75-76` (rama T1-213): `anclable` se queda en el último registro que no se depura para ninguna autoridad, así que la diferencia entre la secuencia del ancla y la cabeza revela cuántos registros depurados hay al final de la cadena. Pasó de la sección e a T1-277.
- No toca código, archivos de control ni `docs/fuentes/`.
