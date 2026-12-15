---
id: T1-259
titulo: API: pasar el almacén de archivos al plugin de red ferroviaria para las conformidades del informe inicial
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-210]
requisitos: [REQ-RED-023]
requiere_humano: true
---

## Objetivo

T1-210 (PR #254, `origin/tarea/T1-210`, `1a0c7ed`) suma `almacen?: Almacen` a `DependenciasDeRedFerroviaria` (`modulos/red-ferroviaria/src/http/index.ts`, líneas 35 a 52) para las actas de conformidad y sus constancias de envío: sin almacén, `registrarConformidadDeCorrecciones` responde 503 `almacen-no-configurado`. Pero `apps/api/src/registro.ts` (línea 48) monta red ferroviaria con `crearPluginDeRedFerroviaria({ db: db(), ...concesionDeLaRed })`, sin almacén. La revisión de la PR #254 (sesión del 2026-12-09, por delegación de Lorenzo) pidió la tarea.

No hay otra que lo cubra: T1-136 pasa el almacén a bienes y a sucesos, no a red ferroviaria; T1-99 y T1-60 (hechas) montaron red sin almacén.

## Criterio de aceptación

- En `modulos` de `apps/api/src/registro.ts`, la entrada de red ferroviaria pasa a `({ db, almacen, concesionDeLaRed }) => crearPluginDeRedFerroviaria({ db: db(), almacen, ...concesionDeLaRed })`, con el mismo `almacen` de `Puertos` que arma `componerModulos` (`src/composicion.ts`, línea 66: un solo `crearAlmacen(configuracion.archivos)`). Sin credenciales nuevas ni otro almacén: no cambia `configuracionDeLosModulos.ts` ni la configuración de `@crm/archivos`.
- Si `DependenciasDeRedFerroviaria` toma también el tamaño máximo de archivo (`tamanoMaximoDeArchivo` de `registrarConformidadDeCorrecciones`) y T1-136 ya sumó `tamanoMaximoDeArchivo` a `Puertos`, se lo pasa igual que a bienes y sucesos; si no, queda anotado.
- El comentario del puerto `almacen` en `Puertos` deja de decir que es solo para las evidencias y nombra las actas de conformidad de red ferroviaria.
- Test de composición en `apps/api` (junto a `src/composicion.test.ts`), con REQ-RED-023 en el título y sin MinIO (un almacén de prueba): el plugin de red ferroviaria recibe el mismo almacén que el de ambiente (y que bienes y sucesos si T1-136 ya está). Si las rutas HTTP del informe inicial ya existen cuando se toma la tarea, además un pedido de conformidad por la API no responde 503 `almacen-no-configurado`; si no existen, queda anotado y se prueba solo la composición.
- `pnpm verificar` pasa.

## Fuentes

- Notas de T1-210 (`origin/tarea/T1-210`, líneas 26 y 49) y revisión de la PR #254, sesión del 2026-12-09.
- REQ-RED-023; ADR 0009 §2; ADR 0017 (A + D); T1-136 como modelo.
- Verificado contra `origin/tarea/T1-210` (`1a0c7ed`): `modulos/red-ferroviaria/src/http/index.ts` (`DependenciasDeRedFerroviaria`, líneas 35 a 52); contra `origin/desarrollo` (`0348382`): `apps/api/src/registro.ts` (`Puertos`, línea 30; red ferroviaria, líneas 44 a 49), `src/composicion.ts` (línea 66) y `src/composicion.test.ts`.

## Notas

- Creada por T1-255 (2026-12-09). Humana: depende de T1-210 (humana; ninguna automática depende de una humana, ADR 0012 §1) y, como T1-136, cambia qué módulos escriben en el almacén COMPLIANCE, que no se puede vaciar. No toca credenciales del almacén.
- Toca las mismas líneas de `registro.ts` que T1-136: si se toman a la vez, la segunda se rebasa sobre la primera.
- Hecha (2026-12-12), sobre `origin/desarrollo` (`c30c449`, con T1-210 integrada):
  - `apps/api/src/registro.ts`: la entrada de red ferroviaria pasa a `({ db, almacen, concesionDeLaRed }) => crearPluginDeRedFerroviaria({ db: db(), almacen, ...concesionDeLaRed })`, con el único `crearAlmacen(configuracion.archivos)` de `componerModulos`. No cambian `composicion.ts`, `configuracionDeLosModulos.ts` ni la configuración de `@crm/archivos`. El comentario del puerto `almacen` de `Puertos` nombra las evidencias, las constancias de tráfico y las actas de conformidad de red ferroviaria.
  - Tamaño máximo: T1-136 sigue `lista`, así que `Puertos` no tiene `tamanoMaximoDeArchivo`, y `DependenciasDeRedFerroviaria` tampoco lo recibe (lo toma `registrarConformidadDeCorrecciones` en `aplicacion/conformidades.ts`, con 50 MiB por omisión). Queda en el predeterminado del módulo; cuando T1-136 lo sume a `Puertos`, hace falta una tarea de red ferroviaria que agregue `tamanoMaximoDeArchivo` a `DependenciasDeRedFerroviaria` y lo pase a la aplicación, y otra de `apps/api` que se lo pase.
  - Las rutas HTTP del informe inicial (conformidad) todavía no existen en `modulos/red-ferroviaria/src/http/`: se prueba solo la composición, no el pedido por la API que no responde 503.
  - Test nuevo `apps/api/src/registro.test.ts` (REQ-RED-023, sin MinIO): con un almacén de prueba en `Puertos`, la fábrica de red ferroviaria lo recibe (y la concesión de la red sigue llegando); con `componerModulos`, red ferroviaria y ambiente reciben el mismo objeto. Las fábricas se envuelven con `vi.fn` sobre la real (`vi.mock` con `importOriginal`); la base es la efímera migrada.
  - Fuera de alcance (otro módulo): el comentario de `almacen` en `DependenciasDeRedFerroviaria` (`modulos/red-ferroviaria/src/http/index.ts`) todavía dice «Pasárselo desde `apps/api` es otra tarea»; queda para la próxima tarea de red ferroviaria que toque ese archivo.
  - Verificación: `pnpm verificar` en verde (444 archivos, 4564 tests) contra la base propia `crm_t1_259`. Revisión de `/delta4c-dev:revision`: en esta sesión no había herramienta para lanzar subagentes, así que la hizo el mismo agente con el rol de `revisor-codigo` (diff chico, sin endpoints ni SQL): sin problemas.
