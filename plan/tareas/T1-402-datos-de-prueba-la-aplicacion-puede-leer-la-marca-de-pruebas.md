---
id: T1-402
titulo: Datos de prueba: la aplicación puede leer la marca de pruebas
etapa: 1
modulo: apps/datos-de-prueba
estado: hecha
depende: [T1-376]
requisitos: []
requiere_humano: true
---

## Objetivo

La carga crea la marca `entorno=pruebas` sin permisos para `crm_app`. Por eso la API no la puede leer, y fuera de producción tiene que arrancar igual cuando la marca es ilegible. Con el permiso, una marca ilegible pasa a ser siempre un error.

## Criterio de aceptación

- Al crear la marca, la carga le da a `crm_app` `USAGE` sobre el esquema `datos_de_prueba` y `SELECT` sobre la tabla, en la misma transacción. Nada más: un test comprueba que `crm_app` no puede escribirla ni borrarla.
- Una base cargada antes de este cambio recibe el permiso al repetir la carga, después de la admisión.
- Los controles de admisión no cambian. `pnpm verificar` en verde.

## Notas

- **Sensible:** toca la marca que separa las bases de prueba de la de producción. Seguimiento de la PR #424.
- **Plan y cómo quedó:** `permitirLeerMarca`, en `apps/datos-de-prueba/src/base.ts`, da `USAGE` del esquema y `SELECT` de la tabla a `crm_app`. Corre al final de la transacción que admite la base, después de todos los controles y de preparar el almacén, tanto si la marca se acaba de crear como si ya estaba. Si la base se rechaza o el almacén falla, no se otorga nada. Los controles de admisión no cambiaron.
- **Marca de otro dueño:** si la marca `entorno=pruebas` la creó otro y `crm_migrador` la puede leer, la base se admitía y se sigue admitiendo, pero el permiso no se da, porque solo lo puede dar el dueño. La carga no lo avisa.
- **Tests** (`apps/datos-de-prueba/src/base.test.ts`, «permisos de crm_app sobre la marca»): los permisos exactos del catálogo, que sean de la misma transacción que la marca, que `crm_app` lea y no pueda escribir, vaciar, alterar ni borrar, la base cargada antes, y que una base rechazada no reciba el permiso. No cambió ningún test existente.
- **`crm_worker` también la lee:** es miembro de `crm_app` con herencia (ADR 0018), así que recibe la lectura sin un permiso propio, y no la puede escribir. No se le otorgó nada. Lo prueba «crm_worker la lee porque es miembro de crm_app». Sirve a T1-386.
- **Exportación completa** (`plataforma/db/src/exportacion.ts`): el resultado no cambia. Exporta solo los esquemas que migra el monorepo, y `datos_de_prueba` no es uno; `crm_exportacion` tampoco recibe permiso sobre la marca. Lo prueba «REQ-PLA-011: la marca sigue fuera de la exportación completa». Si alguien llamara a `exportarEsquemaCompleto` con ese esquema y como `crm_app`, ahora saldría la marca, que no tiene datos personales; hoy nadie lo hace.
- **Limpieza de bases de prueba** (`plataforma/db/src/limpieza.ts`): no cambia. Mira el nombre, la hora y las conexiones de cada base, no sus esquemas ni sus permisos. No hay un test propio que limpie una base con la marca; sus tests siguen en verde.
- **Control de «sin migrar»:** mira qué objetos hay, no sus permisos. Que se decide igual con el permiso dado lo prueba «con el permiso ya dado, la admisión decide igual».
- **Queda afuera, en `apps/api`:** el objetivo dice que con el permiso una marca ilegible pasa a ser siempre un error. Eso falta: `rechazarBaseDeProduccion` (`apps/api/src/marcaDeProduccion.ts`) todavía sigue si la marca es ilegible, y ahí, en su mensaje de error y en `apps/api/README.md` se lee que una base con datos de prueba queda ilegible para `crm_app`, lo que ya vale solo para las cargadas antes. Hace falta una tarea de `apps/api`, y repetir la carga en las bases viejas antes de integrarla.
- **Verificación local:** lint, tipos, límites, trazabilidad y los tests de `apps/datos-de-prueba` y `plataforma/db`. La corrida completa con cobertura queda para el CI.
- **Revisión:** la de código, con la skill `code-review` en contexto aparte, encontró un problema, reproducido con un test y corregido: con una marca de otro dueño, legible solo por columnas, la carga fallaba. La corrección no se volvió a revisar aparte. La de seguridad la hizo la misma sesión que escribió el código, con la lista del rol `revisor-seguridad`: no había forma de lanzarlo aparte.

## Para la revisión final

- **Tema:** 8. Identidad y permisos de la base
- **Prioridad:** alta
- **Qué cambió:** la carga de datos de prueba le da a `crm_app` permiso para leer la marca que separa las bases de prueba de la de producción. Las bases cargadas antes lo reciben al repetir la carga.
- **Por qué es sensible:** toca los permisos de la marca que impide cargar accidentes ficticios en producción (REQ-PLA-003). `crm_app` solo puede leerla. `crm_worker` también la lee, porque hereda los permisos de `crm_app`.
- **Qué mirar:** ¿está bien que el worker pueda leer la marca por ser miembro de `crm_app`, aunque el criterio de la tarea nombra solo a `crm_app`?
- **Si está mal:** se le quita el permiso a `crm_app` con dos `REVOKE` en cada base de prueba y se saca `permitirLeerMarca`. Una base marcada `entorno=produccion`, o migrada y sin la marca, no se toca: la carga la rechaza antes de otorgar nada.
