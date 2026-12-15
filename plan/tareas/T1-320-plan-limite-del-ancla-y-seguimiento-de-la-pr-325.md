---
id: T1-320
titulo: Plan: límite del ancla en el ADR 0020 (lo ya anclado frente a un dueño de la base), su mitigación y seguimiento de la PR #325
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan dos ítems pendientes de la sesión de revisión del 2026-12-15: la decisión C, tomada por delegación de Lorenzo, sobre el hallazgo de diseño del ancla en dos pasos de T1-277 y T1-302 (ítem i), y un seguimiento de la PR #325 (T1-305) para T1-285 (ítem h). Se trabaja sobre `origin/desarrollo` (`fbe6c9f`, con la #325 integrada). No toca código ni archivos de control; el ADR 0020 se enmienda por delegación.

## Criterio de aceptación

- **Ítem i, ADR 0020** ([`docs/adr/0020-…`](../../docs/adr/0020-anclas-con-registro-con-sal-sin-revelar-la-cola-de-depurados.md)):
  - sección nueva «Límites» (el ADR no la tenía), con la frase de la sesión: el anclaje no prueba el contenido de lo ya anclado frente a un operador con privilegios de dueño de la base o superusuario; lo delata la verificación, no el ancla. Cita el hallazgo (`verificar.ts:270-276`; `avanzar` desde `verificado.cursor`; la reproducción da «ancló» y después `integra: false`), la razón y las alternativas descartadas;
  - en «Enmienda del 2026-12-15», «Qué no cambia», «el registro de ancla sigue cubriendo una cadena verificada entera» pasa a «verificada en la foto», con la fecha y el porqué;
  - la mitigación en «Límites», con su estado real en el código y el tiempo de detección (ver Notas).
- **Ítem i, filas:** [`plan/handoff-cierre.md`](../handoff-cierre.md), sección a, y [`plan/decisiones.md`](../decisiones.md), «Aceptadas por delegación», una fila cada una con el formato de las vecinas: «Límite del ancla en dos pasos: lo ya anclado frente a un dueño de la base».
- **Ítem i, mitigación:** tarea nueva [T1-321](T1-321-worker-verificacion-completa-y-periodica-de-la-cadena-de-auditoria-con-alerta.md) (`apps/worker`, humana, depende de T1-290): verificación completa y periódica de la cadena desde el génesis, desacoplada del ancla, que alerta con `integra: false`, con tests `REQ-PLA-003` del caso del límite (anclar, alterar un registro anterior al ancla sin tocar huellas, la pasada siguiente alerta).
- **Ítem h:** [T1-285](T1-285-bienes-la-conciliacion-de-fotos-exige-retencion-compliance-y-el-tipo-de-la-intencion.md) suma en Notas que la constante se llama exactamente `TOLERANCIA_DE_LA_RETENCION_MS`, porque la cita la documentación de `plataforma/archivos` desde la #325 (`SPEC.md` y el JSDoc de `almacen.ts`). Sin cambiar su estado ni su id.
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Pendientes de la sesión de revisión del 2026-12-15: ítem h (#325, T1-305, bajo) e ítem i (decisión C por delegación sobre el hallazgo de diseño de T1-277 y T1-302).
- Código leído en `origin/desarrollo` (`fbe6c9f`): `plataforma/auditoria/src/verificar.ts` (`anclarCabeza`, `verificarHastaLaFoto`, `agregarRegistroDeAncla`, `avanzar`, `avanceInicial`, `verificarCadena`), `plataforma/auditoria/src/cadena.ts` (`problemaDe`, `contenidoDe`), `apps/worker/src/tareas.ts`, `apps/worker/src/exportacion/exportacionCompleta.ts` y `plataforma/archivos/SPEC.md` y `src/almacen.ts` (cita de `TOLERANCIA_DE_LA_RETENCION_MS`).
- Tareas: [T1-290](T1-290-worker-anclar-la-cabeza-con-periodo-fijo-y-publicar-los-anclajes-en-el-almacen-de-anclas.md) (estado `lista`) y [T1-302](T1-302-auditoria-seguimientos-del-ancla-en-dos-pasos.md).

## Notas

- **Humana:** enmienda un ADR aceptado por delegación (sección «Límites») y carga una decisión tomada por delegación; crea una tarea humana. La PR lleva `requiere-humano`.
- **Ítem i (4), si la mitigación ya existía.** Se buscó antes de crear la tarea:
  - `verificarHastaLaFoto` (`verificar.ts`) arranca de `avanceInicial()` (`esperada` 1, `anterior` `GENESIS`, `cursor` `null`): la foto del paso 1 verifica **desde el génesis**, no desde el último ancla. Una alteración del prefijo que no rehízo las huellas la delata `problemaDe` (`cadena.ts`), que recalcula la huella con `contenidoDe` (incluye `antes` y `despues`).
  - Pero el cron del ancla de T1-290 **no existe todavía**: T1-290 está `lista`, y `anclarCabeza()` y `verificarCadena()` no tienen ningún llamador programado (en `apps/worker`, solo `exportacionCompleta.ts` llama a `verificarCadena`, a pedido, en `verificarCadenaEn`). `apps/worker/src` no menciona el ancla.
  - Cuando T1-290 se integre, su pasada recorre la cadena desde el génesis y, si no verifica, no ancla y alerta (criterio «Alertas de la ventana de exposición», punto 1, y «Con la lista vacía»): tiempo de detección, un período de anclaje; y como cada pasada vuelve a fallar en el mismo registro, la cadena no se ancla más pero la alerta se repite en cada período. **No alcanza** como la mitigación pedida: está acoplada al ancla (la sesión pidió «desacoplada») y la pasada que no puede leer los anclajes publicados (almacén caído o manipulado) no ancla sin verificar, así que mientras el almacén no responda nadie verifica la cadena.
  - Decisión: tarea nueva T1-321 de `apps/worker` (el reloj lo pone el worker, ADR 0020, punto 4; `verificarCadena()` ya hace el recorrido completo, así que no hace falta tocar `plataforma/auditoria`), humana porque depende de T1-290. El ADR lo dice en «Límites», con los símbolos y el tiempo de detección (un período de T1-321).
- **Cita de líneas:** el hallazgo dice `verificar.ts:270-276`; en `fbe6c9f`, la llamada a `avanzar` desde `verificado` está en la línea 268, dentro de `agregarRegistroDeAncla` (líneas 257 a 284). El ADR conserva la cita del hallazgo y suma la de `fbe6c9f`.
- **Ítem h:** T1-285 ya pedía `TOLERANCIA_DE_LA_RETENCION_MS`; la nota fija que el nombre no se cambia sin corregir también la documentación de `plataforma/archivos` (otro módulo: otra tarea).
- Ids: T1-320 y T1-321. El siguiente libre es T1-322.
- **Revisión en contexto limpio (2026-12-15), sin problemas; sugerencias:**
  - Aplicada: T1-321 pide que su PR actualice en el ADR 0020, «Límites», la frase «Al 2026-12-15 no existe en el código», que envejece apenas se integren T1-290 o T1-321.
  - Aplicada: T1-321 pide anotar si la foto REPEATABLE READ del recorrido completo (`recorrerEnFoto`) retiene el vacuum mientras dura, y cómo se acota.
  - Descartada: tocar el ADR 0021, «Ventana de exposición». Habla de la cola posterior al último anclaje. La alteración del prefijo ya anclado en la ventana foto-cabeza la cubre «Límites» del ADR 0020, y las dos cosas no se contradicen.
- **Ajuste del 2026-12-15 (hallazgos de la sesión de revisión, por delegación de Lorenzo):**
  - **Credencial de T1-321 (alto/medio).** T1-321 pedía correr `verificarCadena()` con `crm_worker`, pero esa función lee `auditoria.cabeza` y `0003-dueno-propio.sql:134` le quita todo sobre ella a `crm_app`, de quien `crm_worker` hereda (ADR 0018): la tarea no se podía implementar. Decisión: la misma vía de lectura que ya verifica hoy, la de la exportación (`crm_exportacion`, `DATABASE_URL_EXPORTACION`; `exportacionCompleta.ts`, `exportarFoto` y `verificarCadenaEn`), sin permisos nuevos. Evidencia: los grants de lectura los da el migrador (`plataforma/db/src/lecturaDeExportacion.ts:58` USAGE en cada esquema, `:64` SELECT en cada tabla madre, incluidas `auditoria.registro` y `auditoria.cabeza`; llamado desde `plataforma/db/src/migrador.ts:207`), y en una base efímera migrada con todo el monorepo `crm_exportacion` leyó `registro` y `cabeza` y `verificarCadena()` dio `integra: true`, mientras que `crm_worker` y `crm_app` dieron `permission denied for table cabeza`. Alcanza: no hace falta una tarea humana de `plataforma/auditoria` y T1-322 sigue libre. Se ajustaron el criterio «Recorre la cadena», los tests y las Notas de T1-321, y «Límites» del ADR 0020.
  - **«Foto REPEATABLE READ de solo lectura» (bajo).** Era impreciso para `verificarCadena()`: `recorrerEnFoto` (`verificar.ts`) abre su transacción con `.setIsolationLevel("repeatable read")` y **sin** `.setAccessMode("read only")`; si recibe una transacción, usa la que le pasan. Solo el paso 1 del ancla (`verificarHastaLaFoto`) fija `read only`, así que el texto del ADR 0020 (punto 1 y «Enmienda del 2026-12-15»), `plan/decisiones.md` y `plan/handoff-cierre.md`, que hablan de `anclarCabeza()`, es correcto y no se tocó. En T1-321 se corrigió: la tarea abre ella la transacción REPEATABLE READ `read only` y se la pasa, como la exportación.
  - **Seguimiento, sin tarea nueva:** fijar `read only` en `recorrerEnFoto` sería defensa en profundidad, no un arreglo: `verificarCadena()` solo hace SELECT, el único llamador de hoy (la exportación) y T1-321 le pasan una transacción `read only`, y `crm_exportacion` no tiene DML. No se suma a T1-302 (en la PR #327) ni a T1-314 (otro alcance: qué guarda el registro de la verificación para terceros). Lo toma la próxima tarea que toque `recorrerEnFoto`.
