---
id: T1-321
titulo: Worker: verificación completa y periódica de la cadena de auditoría, desacoplada del ancla, que alerta si no verifica
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-290]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Mitigación del límite del ancla que el [ADR 0020](../../docs/adr/0020-anclas-con-registro-con-sal-sin-revelar-la-cola-de-depurados.md) anotó en «Límites» el 2026-12-15 (decisión C de la sesión de revisión, por delegación; [T1-320](T1-320-plan-limite-del-ancla-y-seguimiento-de-la-pr-325.md)). El paso 2 de `anclarCabeza()` (`agregarRegistroDeAncla`, `plataforma/auditoria/src/verificar.ts`) llama a `avanzar` desde `verificado.cursor` y solo reverifica la cola posterior a la foto: si alguien con privilegios de dueño de la base o superusuario altera un registro del prefijo (solo su `despues`, sin tocar huellas) entre la foto y `tomar_cabeza()`, el ancla se publica sobre una cadena que no verifica (reproducido: «ancló» y la verificación posterior dio `integra: false`). El ancla no legitima nada: lo delata la próxima verificación completa. Esta tarea programa esa verificación, **desacoplada del anclaje**, para que corra aunque el ancla no corra, y alerta si la cadena no verifica.

Hoy no existe: `verificarCadena()` no tiene ningún llamador programado (en `apps/worker` solo la llama la exportación completa, a pedido: `src/exportacion/exportacionCompleta.ts`, `verificarCadenaEn`), y la pasada del ancla de [T1-290](T1-290-worker-anclar-la-cabeza-con-periodo-fijo-y-publicar-los-anclajes-en-el-almacen-de-anclas.md), que sí recorre desde el génesis (`verificarHastaLaFoto` parte de `avanceInicial()`), no verifica cuando no puede leer los anclajes publicados.

## Criterio de aceptación

- **Tarea programada propia** (`src/tareas.ts`, cron de pg-boss; nombre `<modulo>.<proposito>`, por ejemplo `auditoria.verificar-cadena`), registrada en la composición junto a la del ancla y aparte de ella, con un período fijo en una constante con su comentario: `// ADR 0020, Límites: verificación completa y periódica, desacoplada del ancla; detecta en un período lo que el ancla no prueba.` El período no es más largo que el del ancla (`PERIODO_DE_ANCLAJE_MS` de T1-288 o como se llame); si se elige otro, la PR dice por qué.
- **Recorre la cadena entera desde el génesis** con `verificarCadena()` de `@crm/auditoria` (su propia foto REPEATABLE READ de solo lectura), con la conexión del worker (`crm_worker`, que hereda lo de `crm_app`, ADR 0018). No llama a `anclarCabeza()` ni escribe en la cadena.
- **Con los anclajes, si se pueden leer:** los lee con `leerAnclajes()` sobre el almacén de anclas (la credencial de lectura de T1-289, como T1-290) y se los pasa en `opciones.anclajes`. Si no puede leerlos (almacén caído, plazo vencido) o `leerAnclajes()` detecta una manipulación, alerta por eso **y verifica igual sin anclajes**: una alteración que no rehízo las huellas se delata recalculándolas. Desacoplada quiere decir esto: que el almacén o el ancla fallen no deja la cadena sin verificar.
- **Alerta:** con `integra: false`, deja un `error` en el log con `primerError.secuencia` y el motivo, y alerta por el mismo canal de avisos que T1-290. Nunca el contenido del registro, la sal ni ninguna huella (ADR 0020, punto 3). Con la cadena íntegra, un `info` con la cantidad de registros verificados. La alerta se emite una vez por pasada: el handler no lanza por `integra: false` (pg-boss lo reintentaría), sí por un error de la base o de la lectura (que se reintenta como cualquier tarea).
- Tests con `REQ-PLA-003` en el título, contra PostgreSQL real (y MinIO donde haga falta el almacén de anclas):
  - con la cadena íntegra, la pasada no alerta y loguea los registros verificados;
  - **el caso del límite:** se ancla con `anclarCabeza()`, después se altera el `despues` de un registro **anterior** al registro de ancla sin tocar huellas (otra conexión con `session_replication_role = replica`, como `plataforma/auditoria/src/ancla.test.ts`), y la pasada siguiente alerta con `integra: false` y la secuencia del registro alterado;
  - con el almacén de anclas que falla al leer y la cadena alterada igual que arriba, la pasada alerta por las dos cosas (no deja de verificar);
  - el log y la alerta no traen la sal, el `despues` del registro alterado ni ninguna huella;
  - la tarea está registrada con su período fijo (en `src/composicion.test.ts`, sumando la expectativa sin quitar ninguna).
- Ningún test existente se afloja. Nada de código cambia fuera de `apps/worker`. `pnpm verificar` pasa.
- **ADR 0020 al día:** la PR actualiza en «Límites» la frase «Al 2026-12-15 no existe en el código» para que nombre la tarea programada y su período (archivo y símbolo), y la de T1-290 si ya se integró. Es el único cambio fuera de `apps/worker`.

## Fuentes

- [ADR 0020](../../docs/adr/0020-anclas-con-registro-con-sal-sin-revelar-la-cola-de-depurados.md), «Límites» (2026-12-15) y punto 4; [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md), punto 4; ADR 0018 (rol del worker); técnico 9.2.5; REQ-PLA-003.
- Decisión C de la sesión de revisión, por delegación (2026-12-15), sobre el hallazgo de diseño de T1-277 y T1-302 (`verificar.ts:270-276`; `avanzar` desde `verificado.cursor`).
- Código leído en `origin/desarrollo` (`fbe6c9f`): `plataforma/auditoria/src/verificar.ts` (`verificarCadena`, `anclarCabeza`, `verificarHastaLaFoto`, `agregarRegistroDeAncla`, `avanzar`, `avanceInicial`), `plataforma/auditoria/src/cadena.ts` (`problemaDe`, `contenidoDe`), `apps/worker/src/tareas.ts` y `src/exportacion/exportacionCompleta.ts`.

## Notas

- Creada el 2026-12-15 por [T1-320](T1-320-plan-limite-del-ancla-y-seguimiento-de-la-pr-325.md).
- **Humana:** depende de T1-290, humana (ninguna automática depende de una humana, ADR 0012 §1), y compone lo que acredita la integridad de la cadena ante la CNRT.
- **Por qué `apps/worker` y no `plataforma/auditoria`:** `verificarCadena()` ya recorre desde el génesis y devuelve `integra` y `primerError`; falta programarla y alertar, y el reloj lo pone el worker (ADR 0020, punto 4). Si la implementación necesitara cambiar `@crm/auditoria`, es otra tarea de `plataforma/auditoria` (humana).
- **Por qué no es un criterio más de T1-290:** la sesión pidió una verificación desacoplada del anclaje, y la pasada de T1-290 no verifica cuando no puede leer los anclajes. Con T1-290 sola, la alteración se detecta en la pasada siguiente del ancla (un período) mientras el almacén responda; con esta, en un período de esta tarea, responda o no.
- El costo es un recorrido completo de la cadena por período (en lotes, sin bloquear escrituras). La PR anota cuánto tarda con el volumen de los tests. También anota si la foto REPEATABLE READ del recorrido (`recorrerEnFoto`) retiene el vacuum de la base mientras dura (el `xmin` de la transacción frena la limpieza de filas muertas en todas las tablas) y, si con el volumen esperado eso importa, cómo se acota (período, lotes o plazo de la sentencia).
