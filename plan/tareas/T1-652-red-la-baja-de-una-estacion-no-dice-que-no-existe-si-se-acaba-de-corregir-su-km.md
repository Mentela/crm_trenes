---
id: T1-652
titulo: Red: la baja de una estación no dice que no existe si se acaba de corregir su km
etapa: 1
modulo: plataforma/red
estado: hecha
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
- **Qué se hizo:** `darDeBajaEstacion` busca de nuevo la versión que vale si la que esperaba dejó de valer, y da 404 solo si no queda ninguna abierta. Vuelve a mirar también que no se haya liberado el nombre, como `corregirKmMalCargado`. Lo dice [SPEC.md](../../plataforma/red/SPEC.md).
  - **Tope:** cinco búsquedas. Si en las cinco le cambian la versión mientras espera, responde 409 «repetí la baja», no 404, y no cambia nada.
  - **Candados:** la búsqueda y su `for update` son los de antes, y sin espera se toman los mismos. La relectura no toma ninguno. No toma el candado del acta ni el de la estación.
  - **También cambia la baja que espera a un cambio de km** (`cambiarKmDeEstacion`), que daba el mismo 404 falso: ahora cierra la versión nueva, o da 409 si la baja va antes de la mudanza, igual que si llegara después. Sale de la misma relectura.
  - Las bajas de ejes y de puntos fijos no cambian: siguen dando 404 si esperan a otra versión.
- **Tests:** siete, en `plataforma/red/src/kmMalCargado.test.ts`, con `crm_app`; ninguno existente cambió. No hay ruta que probar: la función todavía la llaman solo tests. Las correcciones en cadena miran en la base, con `pg_blocking_pids`, que la baja espere a cada una antes de confirmarla. Cuatro se vieron en rojo antes (una corrección, dos seguidas, el tope y la mudanza). Los otros tres ya pasaban y cuidan los 404: la baja que espera a otra baja, la corregida que además se liberó y la que no existe o ya estaba cerrada. Se rompieron además la relectura del nombre, el tope (con 2 y con 6) y el 404 de la relectura: cada cambio hizo fallar algún test.
- **Verificación:** con Node 24, lint, límites, trazabilidad y los tipos de `red`, `red-ferroviaria`, `api` y `worker`, en verde. Tests enteros de `plataforma/red`, `modulos/red-ferroviaria`, `apps/api` y `apps/worker`, en verde. No se corrió `pnpm verificar` completo: queda para el CI.
- **Revisión:** falta la independiente.
