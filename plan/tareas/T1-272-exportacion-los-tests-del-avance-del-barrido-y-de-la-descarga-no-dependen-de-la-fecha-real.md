---
id: T1-272
titulo: Exportación: los tests del avance, del barrido y de la descarga no dependen de la fecha real
etapa: 1
modulo: modulos/exportacion
estado: hecha
depende: []
requisitos: [REQ-PLA-011]
requiere_humano: false
---

## Objetivo

Seguimiento de la sesión de revisión del 2026-12-10, por delegación de Lorenzo (ya anotado en las Notas de T1-184, línea 39). Tres archivos de tests de `modulos/exportacion` fijan el reloj del trabajo en una fecha literal, pero `aprobarPedido` escribe `resuelto_en` con el `now()` de la base (`src/aplicacion/pedidos.ts`, línea 224). Desde que la fecha real pasa la del test, `marcarEnCurso` con el reloj fijo escribe un `en_curso_en` anterior a `resuelto_en` y la base lo rechaza con 23514 (`orden_en_curso_tras_resolucion`, `db/migraciones/0005-fechas-en-orden-y-finitas.sql`, línea 58; T1-184). Los tests empiezan a fallar solos y frenan todo el CI:

- `src/aplicacion/avance.test.ts`, línea 31: `const AHORA = new Date("2027-03-01T12:00:00.000Z")`; falla desde el 2027-03-01 a las 12:00 UTC.
- `src/aplicacion/barridoEnCurso.test.ts`, línea 35: el mismo `AHORA`, con bases `mas(AHORA, N * DIA)` de 30 a 700 días (líneas 121 a 304); los casos que usan `AHORA` sin sumar fallan desde la misma fecha, el resto a medida que la fecha real pasa cada base.
- `src/http/descarga.test.ts`, línea 20: `const BASE = new Date("2027-06-01T12:00:00.000Z")`, que fija `entorno.reloj` en cada `beforeEach` (líneas 26 a 29); falla desde el 2027-06-01 a las 12:00 UTC.

(El pedido de la revisión citaba `src/aplicacion/descarga.test.ts`; el archivo está en `src/http/`.)

## Criterio de aceptación

- En los tres archivos, el instante base sale de la fecha real al correr, no de un literal, **con margen hacia adelante**: se lee una sola vez del reloj de la base en `beforeAll` (por ejemplo `select date_trunc('milliseconds', now() + interval '1 day')` por `entorno.db`) y todo lo demás se arma relativo a esa base (`mas(base, …)`, `HORA`, `DIA`), como hoy se arma relativo a `AHORA` y `BASE`. El margen hace falta porque leer `now()` sin sumarle nada **no alcanza**: `aprobarPedido` escribe `resuelto_en = now()` (`src/aplicacion/pedidos.ts`, línea 224) en una transacción posterior a esa lectura, con microsegundos que un `Date` de milisegundos trunca, así que `marcarEnCurso` con `relojFijo(base)` escribiría un `en_curso_en` anterior a `resuelto_en` y la base lo rechazaría con 23514 en cualquier fecha (`avance.test.ts` crea pedidos en cada test y después usa `relojFijo(AHORA)`; `barridoEnCurso.test.ts`, líneas 110 y 116, igual). Con un día de margen, la base queda siempre después de todo `resuelto_en` que escriba la corrida, aunque el reloj del proceso y el de la base difieran por segundos. Si algún test necesita que la base esté en o antes de la fecha real de la base (una regla que compare contra `now()` en el otro sentido), no se mueve el punto de lectura a cada helper: la tarea se frena y lo anota en Notas.
- **No se aflojan:** cada test sigue afirmando lo mismo (mismos estados, motivos, auditorías, códigos y tiempos relativos). **No cambia ninguna línea con `expect`**: solo las definiciones de `AHORA` y `BASE` y lo que haga falta para inicializarlas. Si para lograrlo hay que cambiar una línea con `expect`, la tarea se frena, pasa a `requiere_humano: true` y lo anota en Notas.
- Se buscan en todo `modulos/exportacion` otras fechas literales con el mismo problema (una fecha fija del test combinada con un `now()` de la base en una regla de orden o de vencimiento) y se corrigen igual; la búsqueda y su resultado quedan en Notas. Hoy, en `origin/desarrollo`, la única otra es `src/dominio/avance.test.ts`, líneas 15 y 16 (2026-12-02 y 2026-12-03), que prueba funciones puras sin base ni reloj del sistema: no tiene el problema y no se toca.
- **Comprobación:** los tests del módulo corren en verde con el reloj del sistema simulado en **2027-03-02** y en **2030-01-01**, el del proceso de los tests y el de PostgreSQL (por ejemplo, `faketime` sobre vitest y una base descartable con `libfaketime`, sin tocar `docker-compose.yml` ni otros archivos de control). La misma corrida en 2027-03-02 sobre `origin/desarrollo` sin el cambio falla con 23514 en `avance.test.ts`, lo que prueba que la simulación reproduce el problema. Comandos y resultados en Notas.
- Nada cambia fuera de los tests de `modulos/exportacion`; ningún código de producción cambia. `pnpm verificar` pasa.

## Fuentes

- Sesión de revisión del 2026-12-10, por delegación de Lorenzo; Notas de T1-184 (línea 39), que ya proponían fijar el reloj relativo a la fecha real.
- REQ-PLA-011; técnico 9.2.6.
- Verificado contra `origin/desarrollo` (`7c22fb7`): `modulos/exportacion/src/aplicacion/avance.test.ts` (línea 31), `src/aplicacion/barridoEnCurso.test.ts` (líneas 35 a 50 y 121 a 304), `src/http/descarga.test.ts` (líneas 20 a 40), `src/dominio/avance.test.ts` (líneas 15 y 16), `src/entorno.test-utils.ts` (`crearRelojDePrueba`, líneas 102 a 114), `src/aplicacion/pedidos.ts` (línea 224) y `db/migraciones/0005-fechas-en-orden-y-finitas.sql` (líneas 58 a 61).

## Notas

- Creada por T1-264 (2026-12-10).
- Ajustada por la revisión de la PR de T1-264 (2026-12-10): la base se lee con un día de margen hacia adelante; leída sin margen queda antes de `resuelto_en` y el test falla igual.
- **Automática:** no cambia líneas con `expect` ni código de producción, y no depende de tareas humanas. Si al hacerla hay que tocar un `expect`, pasa a humana (ver el criterio).
- **Orden con T1-263** (`modulos/exportacion`, humana, lista): T1-263 cambia cómo se arma el barrido en `barridoEnCurso.test.ts`, sin depender de esta ni esta de ella (una automática no depende de una humana; el orquestador no corre dos tareas del mismo módulo a la vez). La que entre segunda rebasa: si T1-263 entra antes, sus tests nuevos también usan la base relativa.
- Otra salida que T1-184 mencionaba (que `aprobarPedido` use el reloj inyectado en vez de `now()`, o que `marcarEnCurso` tome `greatest(ahora, resuelto_en)`) cambia código de producción y queda fuera: esta tarea solo arregla los tests.
- **Fechas fijas de otros módulos, para otra tarea** (búsqueda en `origin/desarrollo`, `7c22fb7`; no se confirmó que fallen):
  - Tests de dominio con `AHORA` literal (`modulos/ambiente/src/dominio/*.test.ts`, `modulos/bienes/src/dominio/observacion.test.ts`, `modulos/sucesos/src/dominio/avisos.test.ts`, `evidencias.test.ts` y `pedidoDeInforme.test.ts`, `modulos/sucesos/src/web/modelo.test.ts`, `plataforma/identidad/src/plugin.test.ts`, líneas 286 y 433): en principio puros o con reloj inyectado; revisar que ninguno compare contra la fecha real.
  - Reglas de orden con `now()` escrito por el test: `modulos/sucesos/src/http/investigacion.test.ts`, líneas 366 y 393 (`cumplida_en = now()` y `verificada_en = now()` frente a `verificada_despues_de_cumplida`, `db/migraciones/0012-investigacion-y-medidas.sql`, línea 48) y `src/http/danos.test.ts`, línea 315 (`reconstruccion_cerrada_en = now()` frente a `reconstruccion_en_orden`, `0013-danos-y-arrollamientos.sql`, línea 42): fallarían si la otra fecha sale de un reloj fijo futuro y la fecha real lo pasa.
  - Tests de integración con `relojFijo` sobre una fecha literal: `modulos/red-ferroviaria/src/aplicacion/*.test.ts` (activosLineales, anexoIII, capas, desvios, eje, limites, obrasDeArte, pasosANivel, progresivas, responsables, situacion, zonas), `src/http/rutas.test.ts` y `modulos/sucesos/src/http/` (capacitaciones, emergencias, parteYRegistro, personasDelAviso, planDeRespuesta): revisar si mezclan el reloj fijo con un `now()` de la base.
- **Hecha (2026-12-14).** Plan: leer la base una vez en `beforeAll` con un ayudante de prueba compartido y dejar todo lo demás igual. `src/entorno.test-utils.ts` suma `instanteBaseDePrueba(db)`: `select date_trunc('milliseconds', now() + interval '1 day')` por `entorno.db`. `AHORA` (en `avance.test.ts` y `barridoEnCurso.test.ts`) y `BASE` (en `descarga.test.ts`) pasan de `const` con literal a `let` que se fija en el `beforeAll`, después de `prepararEntorno()`. Ninguna línea con `expect` cambia (`git diff | grep -E '^[-+]' | grep -c expect` da 0) y no cambia código de producción. Ningún test necesitó que la base quede en o antes de la fecha real.
- **Búsqueda de otras fechas literales** (`grep -rnE '"20[0-9]{2}-[0-9]{2}-[0-9]{2}' modulos/exportacion/src`), con este resultado:
  - `src/aplicacion/barridoConCola.test.ts`, `AHORA = 2028-01-01` (llegó después de que se escribiera la tarea): es el mismo problema, con `marcarEnCurso` y un reloj fijo sobre pedidos aprobados con `now()`. Se corrige igual.
  - `src/http/credencialDeLaAplicacion.test.ts`, `AHORA = 2027-06-01`, dentro del `describe` de la descarga: aprueba por HTTP (`now()`) y después usa `marcarEnCurso` y `marcarListo` con el reloj fijo. Se corrige igual, con un `beforeAll` propio del `describe`. Sus `expect` no miran fechas, así que hoy no falla (ver la comprobación), pero el patrón es el mismo.
  - `src/aplicacion/ordenDeFechas.test.ts`, `ATRASADO = 2020-01-01`: es un reloj atrasado **a propósito**, que prueba que las fechas no queden antes de la resolución. No tiene el problema y no se toca.
  - `src/dominio/avance.test.ts` (2026-12-02 y 2026-12-03): son funciones puras, sin base. No se toca.
- **Comprobación con el reloj simulado.** La imagen `postgis/postgis` (bullseye) no trae libfaketime, y la red no deja bajar el paquete de Debian. Por eso la base descartable es un PostgreSQL 16 local (`apt-get install postgresql-16 faketime`) iniciado con `initdb` en `/tmp` y `LD_PRELOAD=libfaketimeMT.so.1 FAKETIME='@<fecha>' pg_ctl … -p 5499 start`, sin tocar `docker-compose.yml`. Vitest corre con `TZ=UTC faketime -f '@<fecha>' npx vitest run` y `DATABASE_URL=postgres://crm:crm@127.0.0.1:<puerto>/crm_t1_272`, dentro de `modulos/exportacion`.
  - 2027-03-02 12:00 UTC, con el cambio: `Test Files 16 passed (16)`, `Tests 232 passed (232)`.
  - 2030-01-01 12:00 UTC, con el cambio: `Test Files 16 passed (16)`, `Tests 232 passed (232)`.
  - 2027-03-02 sobre `origin/desarrollo` sin el cambio: `Tests 5 failed | 227 passed`, los 5 en `avance.test.ts`. La simulación reproduce el problema. **Diferencia con lo previsto:** no falla con 23514. Desde T1-270, `marcarEnCurso` escribe `greatest(ahora, en_curso_en, resuelto_en)` (`src/aplicacion/fechas.ts`), así que la base no rechaza nada. Lo que falla son los `expect` de fechas (`en_curso_en: AHORA`, `listo_en: AHORA`, …), porque la fecha guardada queda en `resuelto_en` y no en el reloj fijo.
  - 2030-01-01 sobre `origin/desarrollo` sin el cambio: `Tests 24 failed | 208 passed`. Fallan 5 en `avance.test.ts`, 7 en `barridoEnCurso.test.ts`, 10 en `barridoConCola.test.ts` y 2 en `descarga.test.ts`.
- `pnpm verificar` en verde con `DATABASE_URL=postgres://crm:crm@localhost:5432/crm_t1_272` (ver la PR).
- REQ-PLA-011 sigue en curso (lo cierra T1-61): esta tarea no agrega cobertura nueva, así que no cambia su `Estado`.
