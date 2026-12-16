---
id: T1-337
titulo: Sucesos: el respaldo de la emisión del estado de situación se prueba sin depender de la versión de @crm/informes
etapa: 1
modulo: modulos/sucesos
estado: lista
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
