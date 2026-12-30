---
id: T1-652
titulo: Red: la baja de una estación no dice que no existe si se acaba de corregir su km
etapa: 1
modulo: plataforma/red
estado: lista
depende: [T1-613]
requisitos: []
requiere_humano: false
---

## Objetivo

Si `darDeBajaEstacion` de `@crm/red` espera a una corrección del km todavía sin confirmar, después responde 404 «Estación vigente», aunque la estación existe con el km corregido. No daña datos y repetir la baja funciona.

## Criterio de aceptación

- Si la versión que esperaba quedó marcada como mal cargada, busca de nuevo la que vale antes de decir que no existe. La baja se hace sobre la versión corregida (test simultáneo, visto en rojo antes; espera el candado mirándolo en la base, sin pausas fijas).
- Una estación que de verdad no existe sigue dando 404 (test).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- `plataforma/red/src/escritura.ts` (`darDeBajaEstacion`)

## Notas

- Prioridad baja. Hoy solo la llaman tests: `red-ferroviaria` tiene su propia baja, y [T1-651](T1-651-red-ferroviaria-prioridad-alta-corregir-por-una-ruta-el-km-mal-cargado-de-una-estacion.md) comprueba el mismo caso ahí sin esperar a esta.
- La encontró la lectura independiente de la PR #645, 2026-12-30.
