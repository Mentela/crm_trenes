---
id: T1-337
titulo: Sucesos: el respaldo de la emisión del estado de situación se prueba sin depender de la versión de @crm/informes
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: []
requisitos: [REQ-SUC-034]
requiere_humano: false
---

## Objetivo

Destrabar T1-143. El describe «con el @crm/informes de hoy, que no cumple el contrato» de `modulos/sucesos/src/aplicacion/emisionTransaccional.test.ts:232` prueba el respaldo de `emitirConRegistro` (el camino para un `emitir` sin `alRegistrar`) con el `@crm/informes` **real** (`entorno.dependencias`, `:127-128`). Cuando T1-143 haga que el real cumpla el contrato, ese describe deja de probar el respaldo y el caso «REQ-SUC-034: si auditar o publicar falla después de registrar, la reemisión del mismo corte audita y publica una sola vez» (`:254`) falla (`expect(reintento.nuevo).toBe(false)`): con el contrato, la falla de la auditoría ya no deja el informe registrado. Lo vio la corrida de T1-143 del 2026-12-16 (PR #354).

## Criterio de aceptación

- En ese describe, `emitir` recibe como `informes` el `@crm/informes` real **envuelto para ocultar el contrato**: el mismo objeto, con un `emitir` que descarta `alRegistrar` de la entrada y no devuelve `registradoEnTransaccion` (por ejemplo, con `real` anotado como `EmisionTransaccional` de `src/aplicacion/informes.ts`: `{ ...real, emitir: ({ alRegistrar: _ignorado, ...entrada }) => real.emitir(entrada).then(({ registradoEnTransaccion: _r, ...resto }) => resto) }`; sin esa anotación, el `.then` da TS2339 con el `@crm/informes` de hoy, que no declara `registradoEnTransaccion`). Así el describe prueba el respaldo con el real antes y después de T1-143.
- **Sin cambiar títulos ni asserts** de ningún test existente: solo cambia cómo se arma el `informes` del describe (y, si hace falta, el nombre del describe no se toca). Si algún assert tuviera que cambiar, la tarea pasa a humana y se dice por qué en Notas.
- Se comprueba contra la implementación de T1-143: aplicar el patch descrito en las Notas de `plan/tareas/T1-143-*.md` (o una versión mínima de `emitir` que llame a `alRegistrar` dentro de la transacción) en un árbol aparte, sin commitearlo, y correr `pnpm vitest run modulos/sucesos/src/aplicacion/emisionTransaccional.test.ts`: tiene que pasar. Se anota en la PR.
- El comentario de cabecera del test (`:1-4`) dice que el respaldo se prueba con el real envuelto, y por qué.
- `pnpm verificar` en verde.

## Fuentes

- PR #354 (T1-143), 2026-12-16: notas de bloqueo de T1-143.
- REQ-SUC-034; ADR 0012 (contrato de eventos fijado por el consumidor).

## Notas

- Creada por la sesión principal (2026-12-16) al bloquearse T1-143. Automática: no cambia títulos ni asserts. Se suma a `depende` de T1-143.
- **Hecha (2026-12-16, corrida autónoma).** Plan: solo el test; ni títulos ni asserts cambian. En `emisionTransaccional.test.ts`, `realSinContrato()` arma el `@crm/informes` real como `informesDe` de `tablero.ts` (misma base, almacén, plantilla `estadoDeSituacionV1` y reloj de `entorno.dependencias`), anotado como `EmisionTransaccional`, y lo envuelve: `emitir` descarta `alRegistrar` y quita `registradoEnTransaccion`. Las cinco llamadas del describe «con el @crm/informes de hoy, que no cumple el contrato» lo reciben como tercer argumento de `emitir`. La cabecera del archivo dice que el respaldo se prueba con el real envuelto y por qué.
- Evidencia: (1) en `origin/desarrollo` (`ebe2311`, con #354) el test original **pasa** 8/8: #354 solo bloqueó T1-143 y dejó sus notas, `plataforma/informes` todavía no acepta `alRegistrar`; el «hoy debería fallar en desarrollo» de la indicación no se cumple. (2) En un worktree aparte, sin commitear, con una `emitir` mínima de T1-143 (insert y `alRegistrar` en una transacción, `registradoEnTransaccion: true` si vino `alRegistrar`): el test original falla en `:254` con `expected true to be false` (lo mismo que vio T1-143) y el de esta tarea pasa 8/8; los 57 tests de `plataforma/informes` siguen en verde con ese patch.
- `pnpm verificar` en verde: 467 archivos, 5113 tests; lint, tipos, límites y trazabilidad ok.
- Revisión: rol `revisor-codigo` aplicado sin subagentes (no hay herramienta de subagentes en esta corrida), sin problemas. Sugerencia: la configuración de `crearInformes` del test copia la de `informesDe` (no exportada); si cambian las plantillas de `tablero.ts`, hay que actualizar el test.
- REQ-SUC-034 ya estaba en `Estado: hecho`; no cambia.
