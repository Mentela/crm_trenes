---
id: T1-550
titulo: Eventos: a un sistema externo sale solo lo declarado externo
etapa: 1
modulo: plataforma/eventos
estado: hecha
depende: [T1-541]
requisitos: [REQ-PLA-004, REQ-PLA-006]
requiere_humano: true
---

## Objetivo

Todo evento sale por webhook a las suscripciones externas cuyo filtro coincide, y `*` coincide con todos. Así un externo recibiría eventos de cualquier módulo sin que nadie lo haya decidido. Por ejemplo, `sucesos.documento-para-la-cnrt-emitido` se publica al emitir un parte, antes de que el concesionario lo presente. **Tiene que estar antes de dar de alta la primera suscripción externa, de quien sea.**

## Criterio de aceptación

- Un evento se declara externo en su definición, en el contrato del módulo, con su motivo. No se declara en cada llamada a `publicar`, donde se puede olvidar o contradecir.
- Lo que no está declarado externo no sale por webhook, aunque el filtro sea `*`, `modulo.*` o su tipo exacto. Tampoco crea una entrega pendiente.
- Los eventos guardados antes de este cambio cuentan como no declarados: no salen.
- Se comprueba al despachar, antes de enviar y al reencolar: una entrega que ya estuviera en la base, de un evento no declarado, no se manda.
- Los suscriptores internos reciben todo, como hoy.
- Si una suscripción pide por su tipo exacto un evento que no es externo, queda un aviso en el log con el tipo y el id de la suscripción, sin datos del evento y sin repetirlo por cada uno. Con `*` o `modulo.*` no hace falta.
- Los tests existentes que mandan webhooks declaran externos sus eventos al prepararse; sus asserts quedan iguales y la PR nombra cada archivo. Si un assert exige que salga un evento sin declarar, se frena y lo decide la sesión de revisión.
- Si suma una columna a `eventos.outbox`: migración nueva que vale con datos cargados, y grants por columna para `crm_app` y `crm_worker`, con el test de cada rol. Los tests de catálogo se amplían solo con esa columna.
- Tests con PostgreSQL y un receptor HTTP local para los tres filtros: el mismo evento sale declarado y no sale sin declarar. `docs/arquitectura.md` dice, en una línea nueva, cómo se declara. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.5.1; técnico 9.2.1 inc. 4; ADR 0003; REQ-PLA-004 y REQ-PLA-006.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- Hoy ninguna ruta da de alta suscripciones: no sale nada a nadie.
- [T2-86](T2-86-eventos-suscripciones-por-empresa.md) también suma una columna a `eventos.outbox`: la que se integre segunda toma el número de migración siguiente.
- Decidida por la sesión de revisión, 2026-12-28, por delegación. «Interpretación: validar con el asesor». Primero era al revés, declarar los internos (PR #564); se dio vuelta para que ningún módulo quede abierto por olvido. REQ-PLA-004, REQ-PLA-006 y el ADR 0003 no exigen que todo evento salga.

### Qué se hizo (2026-12-28)

- **Cómo se declara.** `eventoExterno({ tipo, version, motivo })`, de la entrada nueva `@crm/eventos/definicion`, en el contrato del módulo. Devuelve solo `{ tipo, version }`, así que el evento se publica igual que hoy. La entrada va aparte del índice porque los contratos también los importa la web, y no lleva nada de Node.
- **Quien publica no la contradice.** `publicar` busca la declaración por tipo y versión, e ignora cualquier otro campo (`externo: true`, `externo: false`, un símbolo). Un test recorre el código y falla si importa esa entrada un archivo que no es el contrato de un módulo o su `dominio/eventos.ts`.
- **Es por versión.** Si cambian los datos y sube la versión, se cambia la misma definición. Un proceso que no cargó el contrato publica como no declarado.
- **`0007-eventos-externos.sql`** suma `eventos.outbox.externo`, `false` por omisión, sin reescribir filas. `crm_app` recibe INSERT de esa columna y `crm_worker`, SELECT. Ninguno puede actualizarla, y un trigger rechaza el cambio también a la dueña. Hace falta la columna porque el despachador corre en el worker, que no conoce los contratos de todos los módulos.
- **El aviso** va por `alFallar`, una vez por suscripción y tipo en cada proceso, después de confirmar el despacho. La memoria nunca pasa de los tipos exactos que piden las suscripciones activas.

### Por dónde puede salir un evento por webhook

Todos terminan en `intentarEntrega` (`src/despachador.ts`), el único lugar que hace el pedido HTTP, y ahí se mira `externo` en la base antes que la marca y la pausa.

| Camino | Qué lo frena si no está declarado |
| --- | --- |
| `despacharOutbox` crea la entrega y su trabajo | No crea ninguno de los dos |
| Un evento que se vuelve a despachar (`despachado_en` en nulo) | Lo mismo |
| El trabajo de una entrega que ya estaba encolada | Antes de enviar: `no_realizada` |
| El reintento de pg-boss ante un 5xx, un 429 o un error de red | Lo mismo: vuelve a leer la base |
| `reencolarRetenidas` | No la encola: `no_realizada` |
| `reencolarPausadas` | Lo mismo, también con la suscripción pausada |
| El trabajo de una `reencolada` o `reanudada` | Antes de enviar: `no_realizada` |
| Una llamada directa a `entregar` | Lo mismo |

**No hay carrera con una entrega ya encolada:** el valor no cambia nunca después de guardado, el trabajo lleva solo el id de la entrega y lo demás se lee de la base en cada intento. `no_realizada` ya existía como estado final; el motivo queda en `ultimo_error`.

### Límites

- **Hoy ningún módulo declara nada: no sale ningún evento.** Los de sucesos los decide T1-551.
- **Al desplegar hay que parar el worker anterior antes de migrar.** No conoce la columna y mandaría lo no declarado. Lo mismo si se vuelve atrás la versión del worker.
- Un evento guardado sin declarar no sale aunque después se lo declare: habría que publicar otro.
- El control de dónde se declara mira qué archivo importa la entrada, no qué hace con ella: un contrato que la reexportara lo saltearía. Un `insert` directo en el outbox como `crm_app` puede poner `externo` en `true`; `pnpm limites` no deja que un módulo escriba en otro esquema.
- El worker escribe el aviso con el título «falló el despacho de los eventos», como los de la marca. Cambiarlo es de `apps/worker`.
- La exportación completa lleva la columna nueva en `eventos/outbox.csv`; no es un dato personal.

### Tests y verificación

- Nuevos: `src/externos.test.ts` (17), con `crm_app`, `crm_worker`, pg-boss y un receptor HTTP local, y `src/definicion.test.ts` (8). Con la función de declarar vacía y sin la columna fallaban 22 de los 25; los otros 3 fijan que los internos reciben todo y el control de dónde se declara. Sacando de a uno los tres controles del despachador, fallan. No pasa por una ruta: ninguna da de alta suscripciones.
- **Tests existentes que ahora declaran externos sus eventos, con los asserts iguales:** `ciclo.test.ts`, `despachador.test.ts`, `despachoComoWorker.test.ts`, `fallasSinMensaje.test.ts`, `marca.test.ts` y `pausa.test.ts`, todos en `plataforma/eventos/src`. Ninguno exigía que saliera un evento sin declarar.
- **Asserts que cambian, solo por la columna `externo`:** en `permisos.test.ts`, el catálogo de `crm_app` exigía INSERT en seis columnas del outbox y ahora en siete. En `permisosDelWorker.test.ts`, las listas cerradas suman `outbox.externo: SELECT` para `crm_worker` y `outbox.externo: INSERT` para `crm_app`, que `crm_worker` hereda.
- Ningún test de otro paquete cambió ni dejó de pasar.
- En verde con Node 24: lint, límites, trazabilidad, los tipos de `@crm/eventos`, `@crm/api`, `@crm/worker`, `@crm/sucesos`, `@crm/ambiente` y `@crm/exportacion`, y Vitest sobre `plataforma/eventos` (17 archivos, 307 tests), `apps/api`, `apps/worker`, `plataforma/db`, `plataforma/informes` y `plataforma/auditoria` (88 y 1201) y `modulos/exportacion`, `modulos/ambiente` y `modulos/sucesos` (198 y 3050). `pnpm verificar` entero queda para el CI.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** media
- **Qué cambió:** un aviso a un sistema externo sale solo si el módulo declaró, con su motivo, que ese evento puede salir. Antes salía cualquiera que coincidiera con lo que el externo pidió. Hoy no hay ninguno declarado, así que no sale nada. En los tests existentes, dos listas de permisos suman la columna nueva; ningún otro assert cambió.
- **Por qué es sensible:** un externo podía enterarse, por ejemplo, de que se emitió un parte para la CNRT antes de que el concesionario lo presentara (contrato 7.6.5.1).
- **Qué mirar:** que lo no declarado no salga es una interpretación y hay que validarla con el asesor. Un evento guardado antes de declararse no sale nunca, ni después: ¿se acepta? Al desplegar, el worker anterior se para antes de migrar.
- **Si está mal:** un sistema externo no recibiría un aviso que le corresponde, y el sistema lo dice solo si pidió ese tipo exacto; o recibiría uno que no. Revertir el código vuelve a mandar todo lo que coincide; la columna puede quedar.
