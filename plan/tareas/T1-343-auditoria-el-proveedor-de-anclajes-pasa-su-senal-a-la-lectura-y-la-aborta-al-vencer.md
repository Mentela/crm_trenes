---
id: T1-343
titulo: Auditoría: el proveedor de anclajes pasa su señal a la lectura y la aborta al vencer el plazo
etapa: 1
modulo: plataforma/auditoria
estado: lista
depende: [T1-308]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #341 (T1-308, integrada en `desarrollo`, `062d667`). `proveedorDeAnclajes(leer, opciones)` (`plataforma/auditoria/src/anclajes.ts:271`) hace competir la lectura con un plazo propio (`plazoMs`, por omisión `PLAZO_DE_LECTURA_DE_ANCLAJES_MS`, 30 s, `:52`; temporizador en `:303-309`), pero llama a `leer()` sin argumentos (`:310`): al vencer, el proveedor rechaza con anclajes no disponibles y la lectura de S3 sigue corriendo, porque no tiene ninguna señal que la corte. Si la composición no le pasa una señal propia a `leerAnclajes`, o el cliente no la respeta, cada lectura colgada queda viva hasta que el cliente S3 la corte. El criterio de la composición de [T1-257](T1-257-api-montar-la-ruta-de-verificarparaterceros-con-statement-timeout-en-los-recorridos.md) (`apps/api`) depende de esto.

## Criterio de aceptación

- **La lectura recibe la señal del proveedor.** `leer` pasa a ser `(signal: AbortSignal) => Promise<LecturaDeAnclajes>`, con la señal obligatoria: el proveedor arma un `AbortController` por lectura y le pasa su `signal`. Una lectura compartida por pedidos simultáneos tiene una sola señal.
- **El proveedor la aborta al vencer.** Cuando vence `plazoMs`, además de rechazar con `AnclajesNoDisponibles("almacen", …)` como hoy, aborta esa señal. Lo que `leer` entregue después se sigue ignorando y la caché negativa no cambia.
- `leerAnclajes(fuente, { signal })` (`:170-174`) le pasa esa señal a `listar` y a `leer` del almacén, como hoy. Si la tarea hace obligatoria también su `signal` (`OpcionesDeLecturaDeAnclajes`, `:66-69`), cambia la **preparación** de los tests que la llaman sin señal (`anclajes.test.ts:123`, `:175`, `:179`, `:209`, `:211`, `:226`, `:255`, `:258`, `:471` y `:679`, más los que sume la tarea), sin cambiar sus asserts.
- **Tests `REQ-PLA-003` (nuevos, en `src/anclajes.test.ts`):** con un `leer` que no se resuelve nunca y `plazoMs` corto, al vencer la señal que recibió `leer` está abortada (`signal.aborted` y el motivo), y el proveedor rechaza como hoy; con dos pedidos a la vez, una sola lectura y una sola señal; una lectura que termina a tiempo no ve su señal abortada.
- `SPEC.md` (`plataforma/auditoria/SPEC.md:103`) dice la firma nueva de `leer`, `plazoMs` con `PLAZO_DE_LECTURA_DE_ANCLAJES_MS` (30 s) y que el proveedor aborta la lectura al vencer (corrige también la fila de la sección e de `plan/handoff-cierre.md` sobre `plazoMs`); el JSDoc de `proveedorDeAnclajes` (`:262-270`) deja de mostrar `() => leerAnclajes(almacen, { signal: AbortSignal.timeout(plazo) })` y muestra `(signal) => leerAnclajes(almacen, { signal })`.
- **Sin cambiar asserts de los tests existentes** del proveedor (un `leer` sin parámetros sigue siendo compatible con la firma nueva).
- `pnpm verificar` en verde.

## Fuentes

- Revisión de la PR #341 (T1-308), 2026-12-16, hallazgo bajo; ADR 0021, puntos 5 y 6.
- REQ-PLA-003; técnico 9.1.4 y 9.2.5.
- Código leído en `origin/desarrollo` (`ebe2311`): `plataforma/auditoria/src/anclajes.ts`, `anclajes.test.ts`, `terceros.ts` y `SPEC.md`.

## Notas

- Creada el 2026-12-16 por [T1-339](T1-339-plan-seguimientos-de-las-pr-341-a-353.md). La revisión pedía sumar el criterio a T1-257, pero el cambio del proveedor es de `plataforma/auditoria` (un solo módulo por tarea): T1-257 se ajustó para pasar la señal del proveedor en la composición y depende de esta.
- **Humana:** es `plataforma/auditoria` (la cadena y sus anclajes), como T1-308. T1-257, que depende de ella, también es humana.
