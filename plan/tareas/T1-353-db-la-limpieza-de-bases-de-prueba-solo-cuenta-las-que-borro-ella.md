---
id: T1-353
titulo: DB: la limpieza de bases de prueba solo cuenta como borradas las que borró ella, sin carrera con otra corrida
etapa: 1
modulo: plataforma/db
estado: hecha
depende: [T1-336]
requisitos: [REQ-PLA-002]
requiere_humano: false
---

## Objetivo

Urgente: el test «REQ-PLA-002: un error al borrar una base se avisa y no corta la limpieza ni la corrida» (`plataforma/db/src/limpieza.test.ts:129`, de T1-336, PR #371) falla de forma intermitente en cualquier PR (lo vio la sesión de revisión en el CI de la #380: `expected [] → received ["crm_prueba_…"]`). Causa, en `limpiarBasesHuerfanas` (`plataforma/db/src/limpieza.ts:72`): el DROP iba con `if exists`. Si el dueño de una base listada la borra entre el listado y el DROP, el `if exists` no falla y la limpieza la cuenta como «borrada» aunque no la borró ella (y aunque, como `crm_migrador`, no podía borrarla).

## Criterio de aceptación

- `drop database` sin `if exists`. Un 3D000 (la base ya no estaba) no se cuenta como borrada ni se avisa. Solo se cuenta como borrada la base que borró el DROP de esta llamada.
- Una base inválida (`datconnlimit = -2`: otra corrida la está borrando, o un DROP se cortó) no se intenta desmarcar como plantilla, porque PostgreSQL lo rechaza (`cannot alter invalid database`): va directo al DROP.
- Tests `REQ-PLA-002` nuevos que simulan la carrera (una base vieja, y una plantilla propia vieja, que desaparecen entre el listado y el DROP): ni borradas ni avisadas. Fallan con el código anterior.
- Sin cambiar asserts de tests existentes. `pnpm verificar` en verde.

## Fuentes

- Diagnóstico de la sesión de revisión sobre el CI de la PR #380 (T1-249), 2026-12-18.
- Código leído en `origin/desarrollo` (`702e8e7`): `plataforma/db/src/limpieza.ts` y su test.

## Notas

- Creada y hecha el 2026-12-18 por la sesión principal, a pedido de la sesión de revisión, como tarea automática urgente: el test intermitente frena el CI de todas las PR. Va con su propia PR (no por un PR de plan) para destrabar la #380 cuanto antes.
- **Gancho de test:** `OpcionesDeLimpieza.antesDeBorrar`, que corre entre el listado y el borrado de cada base, solo para simular la carrera. Los tests nuevos reintentan con una base nueva (hasta veinte veces) cuando la base vieja la agarra antes la limpieza de otro proceso del servidor compartido: lo que comprueban es la llamada en la que el borrado simulado fue el que la borró.
- Antes del arreglo, los dos tests nuevos y el intermitente fallaban juntos en este servidor; después, 11/11 en ocho corridas seguidas con otras tandas usando el mismo PostgreSQL.
- **Queda para la sección e:** el test existente «una plantilla propia vieja (y su provisoria) se desmarca y se borra» también puede fallar si otra limpieza del mismo servidor está borrando la plantilla a la vez (estado final igual, pero `existe` ve la base durante el DROP ajeno). Con el arreglo de las inválidas es menos probable.
- **Corrección de la revisión (2026-12-18):** los tests anteriores «una reciente, o una vieja con una conexión abierta, no se borra» y «una plantilla propia vieja (y su provisoria) se desmarca y se borra» seguían intermitentes con limpiezas de otros procesos en el mismo servidor (4 corridas en paralelo: fallaban 5 de 12). Causas y arreglos:
  - `alter database … is_template false` sobre una base que otra corrida ya empezó a borrar (inválida después del listado) contesta con un **FATAL** 55000 que cierra la conexión: la limpieza avisaba un error, no borraba esa base y tampoco las siguientes (`Connection terminated unexpectedly`, más una excepción no capturada del cliente). Ahora la plantilla se desmarca en una conexión aparte (`desmarcarPlantilla`), ese FATAL no es un error y la base va al DROP; el cliente del listado tiene manejador de `error`.
  - Dos limpiezas que desmarcan la misma plantilla a la vez: la segunda falla con `tuple concurrently updated` (XX000), avisaba y no la borraba. Ahora sigue al DROP.
  - Tests nuevos `REQ-PLA-002` (fallaban antes del arreglo): «una plantilla propia que otra corrida empieza a borrar después del listado…» y «una plantilla propia que otra corrida desmarca a la vez…».
  - En el test: `crear` marca la plantilla en el mismo `create database … is_template true` (con un `alter` aparte, otra limpieza podía invalidarla en el medio: `cannot alter invalid database` dentro de `crear`), y la base `ocupada` se crea con `crearOcupada`, que repite con una base nueva si otra limpieza la borra antes de conectarse (`database … does not exist`). Los reintentos de `limpiarConCarrera` pasan de 5 a 20: con 4 corridas en paralelo el borrado simulado choca con el de otra limpieza en casi la mitad de los intentos. Sin cambiar asserts ni títulos.
  - Después: 20 de 20 corridas en verde (5 tandas de 4 `vitest run limpieza.test.ts` en paralelo contra el mismo servidor).
