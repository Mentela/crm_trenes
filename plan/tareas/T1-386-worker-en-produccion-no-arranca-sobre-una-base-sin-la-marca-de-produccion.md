---
id: T1-386
titulo: Worker: en producción no arranca sobre una base sin la marca de producción
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-385, T1-85, T1-402, T1-430]
requisitos: []
requiere_humano: true
---

## Objetivo

Lo mismo que [T1-385](T1-385-api-en-produccion-no-arranca-sobre-una-base-sin-la-marca-de-produccion.md), en el worker: sobre una base con datos de prueba, sus relojes generarían avisos y eventos de accidentes que no existieron.

## Criterio de aceptación

- Con `NODE_ENV=production`, antes de registrar tareas y suscriptores, el worker lee la marca con las mismas reglas que la API y su credencial (`crm_worker`). Sin la marca, con `pruebas` o si no la puede leer, sale con un error claro y no corre ninguna tarea. Un test por caso.
- Fuera de producción rechaza una base marcada `produccion`, como la API desde T1-385, y también una marca que existe y no se puede leer. Sin marca o con `pruebas`, arranca.
- El README o `docs/arquitectura.md` suma a `crm_worker` en los permisos que da quien crea la marca.
- Los tests que hoy arrancan en modo producción crean la marca en su base; ningún assert se afloja. `pnpm verificar` en verde.

## Notas

- **Sensible:** cambia el arranque en producción. La marca la crea el despliegue: [handoff](../handoff-cierre.md), sección c.
- Depende de [T1-85](T1-85-worker-registrar-stc-y-trafico.md) solo por orden: tocan el mismo paquete.
- `apps/api/src/exportacionDePuntaAPunta.test.ts:115` arranca el worker en modo producción sobre una base sin la marca. La pone [T1-430](T1-430-api-la-prueba-de-la-exportacion-arranca-el-worker-con-la-marca-de-produccion.md), que va antes.
- Fuera de producción espera a [T1-402](T1-402-datos-de-prueba-la-aplicacion-puede-leer-la-marca-de-pruebas.md), que da permiso para leer la marca de pruebas.
- **Plan:** (1) un test por caso con el worker y pg-boss reales; (2) `apps/worker/src/marcaDeProduccion.ts`, llamado al principio de `arrancar` en `worker.ts`; (3) la marca en los tests que arrancan en modo producción; (4) la línea de permisos.
- **Hecho (2026-12-24).** `comprobarMarca` corre antes de migrar, de arrancar pg-boss y de registrar tareas y suscriptores, con las reglas de la API. En producción rechaza la marca ausente, vacía, con `pruebas`, con más de una fila, sin permiso o que no se pudo leer. Fuera de producción rechaza `produccion`, sin permiso o que no se pudo leer; sin la marca, vacía o con `pruebas`, arranca.
- **Topes:** 3 s la consulta en la base, 5 s conectarse y 5 s cada consulta del lado del worker. Hay tests con la tabla bloqueada, con una base que acepta la conexión y no contesta, y con una que calla al llegar la consulta.
- **La base no contesta:** es un motivo aparte (`sin-respuesta`), que dice que la marca puede no faltar y pide no crearla. Solo lleva el código del error, sin usuario, clave ni servidor. También cae acá cualquier otro error de lectura, como una clave rechazada.
- **Permisos de `crm_worker`:** no necesita un `grant` propio. Lee la marca por ser miembro de `crm_app` (ADR 0018): los tests la crean con el SQL de `apps/api/README.md`, que solo nombra a `crm_app`, y al sacarle el permiso a `crm_app` el worker deja de leerla. `docs/arquitectura.md` lo dice así. `apps/api/README.md` no se tocó, para no salir del módulo: la frase que falta ahí va con la tarea que unifique la lectura de la marca.
- **Tests existentes:** crean la marca `worker.test.ts`, `principal.test.ts`, `avisosDeLaConcesion.test.ts`, `conciliarFotos.test.ts`, `conciliarPdfsDelActa.test.ts`, `stcYTrafico.test.ts` y `exportacion/limpiezaPeriodica.test.ts`. Ningún assert existente cambió.
- **Verificación:** lint, tipos, límites y trazabilidad en verde; vitest en `apps/worker`, `plataforma/eventos` y `apps/api/src/exportacionDePuntaAPunta.test.ts`, 419 tests en verde. La corrida completa con cobertura queda para el CI. Sin la llamada a `comprobarMarca`, los tests de rechazo fallan.
- **Revisión:** la hizo el mismo agente que implementó, con los roles de código y de seguridad del plugin, porque en la sesión no se podían lanzar subagentes. Sin hallazgos. Falta una revisión independiente.
- **Sin cubrir:** la marca se lee en la base de `DATABASE_URL_WORKER` (o la que la reemplaza). Si `DATABASE_URL_MIGRACION` o `DATABASE_URL_EXPORTACION` apuntan a otra base, no se nota; en la API pasa lo mismo con `DATABASE_URL_MIGRACION`.
- **Tarea propuesta:** unificar en un paquete de `plataforma/` la lectura de la marca, que hoy está en `apps/api/src/marcaDeProduccion.ts`, `apps/worker/src/marcaDeProduccion.ts` y `plataforma/eventos/src/marca.ts`. De paso, la lectura de la API recibiría el tope de tiempo de la consulta, que hoy no tiene: con la tabla bloqueada, su arranque espera.

## Para la revisión final

- **Tema:** 8. Identidad y permisos de la base. Es el más cercano: no hay un tema para el arranque del worker.
- **Prioridad:** alta
- **Qué cambió:** en producción, el worker no arranca si la base no tiene la marca `entorno=produccion` (tabla `datos_de_prueba.marca`), si dice `pruebas` o si no la puede leer. Fuera de producción no arranca si la marca dice `produccion` o si existe y no la puede leer. Lo comprueba antes de migrar y de registrar tareas. Los tests del worker que arrancan en producción ahora crean la marca; ningún assert existente cambió.
- **Por qué es sensible:** cambia el arranque en producción. Sin la marca no corren los relojes de plazos ni salen los avisos, tampoco en un worker que hoy funcione y se reinicie con esta versión. La marca evita que se generen avisos de accidentes ficticios (técnico 9.1.4, REQ-PLA-003).
- **Qué mirar:** ¿el procedimiento de despliegue crea la marca, con los permisos para `crm_app`, antes de levantar esta versión del worker, y `crm_worker` es miembro de `crm_app` en la base de producción?
- **Si está mal:** el worker sale con 1 al arrancar y el error dice qué falta. Se corre el SQL de `apps/api/README.md` como administrador de la base y se vuelve a levantar. Si la base dice `pruebas`, no se cambia la marca: se usa otra base.
