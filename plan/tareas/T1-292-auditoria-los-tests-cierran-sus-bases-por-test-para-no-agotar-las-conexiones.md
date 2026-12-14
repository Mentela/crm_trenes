---
id: T1-292
titulo: Auditoría: los tests cierran sus bases por test para no agotar las conexiones del Postgres de CI
etapa: 1
modulo: plataforma/auditoria
estado: hecha
depende: [T1-269]
requisitos: []
requiere_humano: true
---

## Objetivo

El job «verificar» de CI falla de forma intermitente con SQLSTATE `53300` («remaining connection slots are reserved for roles with the SUPERUSER attribute» o «too many clients already») en cualquier PR sobre `origin/desarrollo` `56a085b`. El Postgres de CI (`postgis/postgis:17-3.5`, `max_connections` por omisión: 100, 97 para roles sin superusuario) no alcanza porque varios tests de `plataforma/auditoria` acumulan las bases efímeras que crean (`crearBaseDePrueba`, cada una con sus pools) hasta un `afterAll`, mientras otros archivos corren en paralelo. Esta tarea hace que cada test de `plataforma/auditoria/src/*.test.ts` cierre las bases que creó al terminar, sin cambiar ningún assert.

## Criterio de aceptación

- **Ningún assert cambia.** Solo cambia el ciclo de vida de las bases de prueba: ningún `expect`, ningún título de test, ningún `skip` ni `only`.
- **Cada test cierra las bases que creó.** En `auditoria.test.ts`, `terceros.test.ts`, `ancla.test.ts` y `limites.test.ts`, a nivel de archivo: un `beforeEach` anota cuántas bases hay abiertas, un `afterEach` cierra en serie (en orden inverso) las que el test agregó, y el `afterAll` cierra en serie las que quedan (las de `beforeAll`, que viven todo el archivo). Ya no hay `Promise.all` de cierres: cada `cerrar()` abre una conexión de administrador para el `drop database`, y cerrarlas todas juntas era una ráfaga de unas 49 conexiones. El `afterEach` propio del `describe` de T1-269 en `terceros.test.ts` queda redundante y sale. `historial.test.ts` (una base en `beforeAll`), `historial-usos.test.ts` y `huella.test.ts` no acumulan bases y no cambian.
- **Pico de conexiones medido con Postgres a 100.** Con un Postgres como el de CI (`postgis/postgis:17-3.5`, `POSTGRES_USER/PASSWORD/DB=crm`, `max_connections` por omisión, sin init) y `DATABASE_URL=postgres://crm:crm@localhost:5433/crm CI=true pnpm test:cobertura`, dos corridas seguidas en verde, con el pico de `select count(*) from pg_stat_activity` muy por debajo de 97.
- `pnpm verificar` pasa. Nada cambia fuera de `plataforma/auditoria` y de este archivo.

## Fuentes

- Corridas fallidas del job «verificar» en las PR abiertas sobre `56a085b` (#298, #300 y otras), con `53300`.
- REQ-PLA-003 (los tests tocados lo cubren; su estado no cambia).
- Verificado contra `origin/desarrollo` (`56a085b`): `plataforma/auditoria/src/auditoria.test.ts` (`abiertas` y `afterAll` con `Promise.all`, líneas 21 a 34), `terceros.test.ts` (`afterAll` de archivo, líneas 69 a 73; `afterEach` con `splice` solo en el `describe` de T1-269, líneas 724 a 730), `ancla.test.ts` (líneas 20 a 31) y `limites.test.ts` (líneas 13 a 24).

## Notas

- **Diagnóstico** (reproducido con un Postgres como el de CI): `auditoria.test.ts` crea unas 54 bases (`baseMigrada` y `baseConDuenoSinSuperusuario`) que se acumulaban en `abiertas` hasta un `afterAll` que las cerraba todas con `Promise.all`; `terceros.test.ts` solo cerraba por test en el `describe` de T1-269, y los `describe` anteriores acumulaban 17 a 19 bases (`baseConCadena` más `crearPool` con `max` 40). Juntos, con el resto de los archivos en paralelo, superaban las 97 conexiones de no superusuario. `ancla.test.ts` (5 bases) y `limites.test.ts` (10 bases) tenían el mismo patrón, en menor escala.
- **Por qué en local pasa:** el Postgres de `pnpm infra` arranca con `max_connections=400` (`docker-compose.yml`, línea 9); el servicio de CI no lo fija y queda en 100.
- **El fondo sigue pendiente como archivo de control:** subir `max_connections` del servicio de Postgres en `.github/workflows/ci.yml` (o acotar los workers de Vitest) es un cambio de un archivo de control; sigue en la sección e de `plan/handoff-cierre.md` (en `56a085b` todavía no figura: lo carga la sesión que coordina las PR, no esta tarea, que no edita el handoff). Esta tarea solo baja el consumo de los tests de `plataforma/auditoria`.
- **Humana:** crea su propia tarea (no salió de un plan revisado), así que la integra una persona. Desbloquea el CI de todas las PR abiertas.

### Verificación (2026-12-14, sobre `56a085b`)

- `pnpm verificar` contra el Postgres de `pnpm infra` (puerto 5432, base propia): verde. Lint, tipos, límites, trazabilidad (`ok`, 277 requisitos, 91 hechos, 102 con test) y 449/449 archivos, 4690/4690 tests.
- Postgres como el de CI (`postgis/postgis:17-3.5` en el puerto 5433, `max_connections` 100 comprobado con `show max_connections`), `DATABASE_URL=postgres://crm:crm@localhost:5433/crm CI=true pnpm test:cobertura` dos veces seguidas: las dos en verde (449/449 archivos, 4690/4690 tests), sin ningún `53300`. Pico de `select count(*) from pg_stat_activity` (muestreado cada 0,3 s, incluye la conexión del propio muestreo y los procesos de fondo del servidor): 29 en la primera corrida y 25 en la segunda, contra el límite de 97 para roles sin superusuario.
- Sin el arreglo, el mismo Postgres reproducía el `53300` de CI (diagnóstico de la sesión que coordina las PR).
