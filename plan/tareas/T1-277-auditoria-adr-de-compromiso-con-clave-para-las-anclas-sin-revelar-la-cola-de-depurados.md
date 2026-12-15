---
id: T1-277
titulo: Auditoría: ADR de compromiso con clave (sal o HMAC) para las anclas, sin revelar cuántos registros depurados hay al final de la cadena
etapa: 1
modulo: plataforma/auditoria
estado: hecha
depende: [T1-213]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #274 (T1-213), que la sesión de revisión del 2026-12-10 sacó de la deuda técnica del handoff: toca la auditoría inviolable y lo que se deja ver de registros depurados (efecto legal y datos personales), así que por el corte de alcance del 2026-12-10 va a tarea y no a deuda.

En `origin/tarea/T1-213` (`23a6f7c`), `plataforma/auditoria/src/verificar.ts`, líneas 75 y 76: `anclable` se mueve solo a los registros que `seDepuraParaAlgunaAutoridad` no depura, así que el ancla se queda en el último registro no depurado. Quien recibe el ancla y conoce la cabeza (o el total de registros) ve la distancia entre las dos: cuántos registros depurados hay al final de la cadena y, con anclas sucesivas, cuándo se agregaron. Es un metadato de los registros depurados que el historial no deja ver.

La salida de fondo es un compromiso con clave (HMAC o huella con sal) en lugar del SHA-256 sin sal, que es la alternativa que la fila «El historial no devuelve ninguna huella» (sección a de `plan/handoff-cierre.md`; `plan/decisiones.md`) dejó para un ADR. Es una decisión de arquitectura: por la regla de la casa no se toma sola.

## Criterio de aceptación

- **ADR en Propuesta.** Un ADR nuevo en `docs/adr/` (siguiente número libre; hoy 0019 lo usa la rama de T1-84), `Estado: Propuesta`, que decide:
  - si las anclas (y, si corresponde, la cadena) pasan a un compromiso con clave (HMAC con clave guardada fuera de la base, o sal por registro) y cómo se verifica para terceros sin entregar la clave (técnico 9.1.4 y 9.2.5);
  - qué publica el ancla para no revelar cuántos registros depurados hay al final de la cadena (por ejemplo, anclar siempre la cabeza con el compromiso con clave, o publicar el ancla solo hacia quien puede ver ese contenido);
  - qué pasa con las anclas ya publicadas y con la cadena existente (sin reescribir registros: la auditoría es inalterable);
  - la cita de cada regla: Ley 25.326, art. 4 y 5; técnico 9.1.4 y 9.2.5; REQ-PLA-003.
- Al escribir el ADR, la tarea pasa a `bloqueada` (regla de decisiones de arquitectura de CLAUDE.md) y la PR lleva `requiere-humano`. No se implementa nada hasta que una persona acepte el ADR.
- Aceptado el ADR, se implementa en `plataforma/auditoria` con tests con REQ-PLA-003 en el título: con registros depurados al final de la cadena, lo que se publica no deja calcular cuántos son; la verificación con anclajes (`verificarCadena`, `comprobarRegistro`) sigue pasando con anclas viejas y nuevas. Ningún test existente se afloja.
- `pnpm verificar` pasa.

- **Condiciones de la aceptación del ADR 0020** (por delegación, 2026-12-14, [T1-295](T1-295-plan-aceptacion-del-adr-0020-y-seguimientos-de-las-pr-299-y-301.md)):
  - test con REQ-PLA-003 de que el registro de ancla (el de la sal, ADR 0020, punto 3) **no sale** por `historialDelModulo` (para ningún módulo ni autoridad), ni en los logs (sin la sal ni la huella: un log de `anclarCabeza()` lleva a lo sumo la secuencia) ni en los eventos del outbox;
  - la **periodicidad fija** (ADR 0020, punto 4) **no** la programa esta tarea: `anclarCabeza()` no tiene reloj ni cron; la decide y la programa `apps/worker` ([T1-290](T1-290-worker-anclar-la-cabeza-con-periodo-fijo-y-publicar-los-anclajes-en-el-almacen-de-anclas.md)), citando `// ADR 0020, punto 4: periodicidad fija que no depende del contenido; nunca a raíz de un pedido de una autoridad.` Esta tarea lo deja escrito en `SPEC.md` del paquete.
- Lo que publica `anclarCabeza()` es exactamente `{ secuencia, huella }` del registro de ancla (ADR 0021, punto 1; el almacén lo implementa [T1-287](T1-287-archivos-almacen-de-anclas-con-versiones-escritura-condicional-y-retencion-fija.md)). La opción `hueco` del registro de ancla (ADR 0021, «Límites») es de [T1-288](T1-288-auditoria-leeranclajes-compartido-y-proveedor-perezoso-de-anclajes-en-verificarparaterceros.md), que depende de esta.

## Fuentes

- Revisión de la PR #274 (T1-213), 2026-12-10; pedido de la sesión de revisión sobre la PR #280 (T1-276): auditoría con efecto legal o seguridad no va a deuda.
- `plan/handoff-cierre.md`, sección a, fila «El historial no devuelve ninguna huella» (alternativa descartada: «compromiso con clave (HMAC o sal, pide ADR)»).
- REQ-PLA-003; técnico 9.1.4 y 9.2.5; Ley 25.326, art. 4 y 5; CLAUDE.md, «Decisiones de arquitectura».
- Verificado contra `origin/tarea/T1-213` (`23a6f7c`): `plataforma/auditoria/src/verificar.ts`, líneas 75 y 76 (`if (!seDepuraParaAlgunaAutoridad(fila.antes, fila.despues)) anclable = { secuencia: esperada, huella: fila.huella };`).

## Notas

- Creada por T1-276 (2026-12-10). Estaba como fila de la sección e del handoff; la sesión de revisión pidió sacarla de la deuda.
- **Humana:** `plataforma/auditoria` siempre lo es, pide un ADR y depende de T1-213 (humana, PR #274 sin integrar).
- Si T1-213 se integra con otro arreglo para el ancla, la tarea revisa si el metadato sigue a la vista antes de escribir el ADR.
- **Bloqueada (2026-12-14), ADR en Propuesta:** [ADR 0020](../../docs/adr/0020-anclas-con-registro-con-sal-sin-revelar-la-cola-de-depurados.md). Revisado antes de escribirlo (lo pedía la nota anterior): T1-213 está integrada (`53088cc`, PR #274) y en `origin/desarrollo` (`89b4cc1`) `plataforma/auditoria/src/verificar.ts`, líneas 75 y 76, sigue anclando el último registro no depurado: el metadato de la cola de depurados sigue a la vista. `anclarCabeza()` todavía no está compuesta en `apps/`, así que no hay anclas publicadas en producción.
- **Qué propone el ADR:** recomienda la opción C, un registro con una sal aleatoria de 32 bytes que `anclarCabeza()` agrega a la cadena antes de cada ancla, y anclar ese registro (que es la cabeza): no cambia la huella, el formato del ancla ni la verificación; anclas viejas y nuevas verifican igual; la sal queda en la cadena (no hay clave que custodiar 10+ años). Segunda opción: compromiso con sal por ancla fuera de la cadena (D). Descarta HMAC con clave fuera de la base (E) y sal por registro en la huella (F). Exige que toda huella de la cadena que salga del sistema (por ejemplo, la exportación de STC «con la huella de la cadena») salga por `anclarCabeza()`.
- **Sin código:** no se tocó `plataforma/auditoria`; la implementación (tests REQ-PLA-003 listados en «Consecuencias» del ADR) espera a que una persona acepte el ADR. La PR lleva `requiere-humano`. `plan/decisiones.md` y `plan/handoff-cierre.md` no se tocan en esta tarea (fuera de su alcance): al aceptar el ADR conviene actualizar la fila «El historial no devuelve ninguna huella».
- **Lista (2026-12-14, T1-295):** el ADR 0020 se integró con la PR #299 (`df2b43e`) y la sesión de revisión lo aceptó por delegación de Lorenzo con la opción C. La tarea pasa de `bloqueada` a `lista` para implementarlo con las dos condiciones del criterio. Sigue siendo humana.
- **Plan (2026-12-14, implementación):** 1) tests primero en `ancla.test.ts` (REQ-PLA-003): registro de ancla con sal, cola de depurados no calculable, huella no recalculable sin la sal, anclas viejas y nuevas mezcladas, publicar después de confirmar, cadena rota, transacción fallida, reintento por serialización, `publicar` que falla, transacción del llamador, historial, logs y outbox; 2) `anclarCabeza()` en `verificar.ts`; 3) `historialDelModulo("auditoria")` lanza; 4) SPEC.md; 5) ajustar los tests que contaban la cabeza sin el registro de ancla.
- **Hecho (2026-12-14):** `anclarCabeza()` (`plataforma/auditoria/src/verificar.ts`) abre su propia transacción REPEATABLE READ (rechaza una del llamador), verifica la cadena, agrega con `auditar()` el registro de ancla (`ACTOR_DEL_ANCLA` = `sistema:auditoria.ancla`, `anclar`, `auditoria.ancla/<secuencia verificada>`, `despues` `{ sal }` de 32 bytes) y, después de confirmar, publica exactamente `{ secuencia, huella }` de ese registro. `40001` y `40P01` reintentan todo el ancla (hasta 3 intentos). Se retiró la regla de T1-213 (último no depurado); `seDepuraParaAlgunaAutoridad()` sigue exportada en el historial. `historialDelModulo("auditoria")` lanza (ADR 0020, punto 3). `verificarCadena()` sigue `async` (un lote o un anclaje mal formado rechaza la promesa). SPEC.md, «Qué se ancla», reescrita (incluye la periodicidad fija como responsabilidad de `apps/worker`, T1-290, con la cita pedida); se quitó «Dos anclas con un registro depurado entre medio», que el registro con sal cierra. Patrón nuevo en `docs/arquitectura.md`.
- **Enmienda (2026-12-15, [T1-301](T1-301-plan-seguimientos-de-las-pr-309-a-312-y-enmienda-del-adr-0020.md)):** la nota «Hecho» de arriba describe el diseño de una sola transacción REPEATABLE READ que reintenta todo el ancla. Lo integrado con la #312 (`d7803b3`) es otro, y así lo dice ahora el ADR 0020 (punto 1, «Enmienda del 2026-12-15»): `verificarHastaLaFoto` recorre la cadena en una foto REPEATABLE READ de solo lectura, y `agregarRegistroDeAncla`, en una transacción corta (READ COMMITTED; hacerlo explícito es de [T1-302](T1-302-auditoria-seguimientos-del-ancla-en-dos-pasos.md)), toma la cabeza con `tomar_cabeza()`, verifica la cola confirmada después de la foto y el final contra la cabeza y agrega el registro de ancla. `40001` y `40P01` reintentan solo esa transacción corta (hasta 3 intentos). El texto de la nota «Hecho» se deja como estaba, como registro de lo que se anotó al cerrar.
- **Tests:** los 5 de T1-213 en `ancla.test.ts` se reemplazaron por 13 de esta regla (lo pide el ADR 0020, «Consecuencias»), con más asserts que antes. En `auditoria.test.ts`, 8 tests de anclaje que esperaban el ancla en la cabeza de los registros cargados ahora la esperan en el registro de ancla que se agrega después (una secuencia más y un registro más en la cuenta); dos que recortaban el final borran también el registro de ancla, para seguir probando el anclaje posterior al final. Ninguno se aflojó: siguen afirmando valores exactos.
- **Fuera de alcance (anotado):** programar `anclarCabeza()` con periodicidad fija y publicar en el almacén de anclas es de T1-290 (`apps/worker`); la opción `hueco` es de T1-288; la exportación de STC con la huella de la cadena, de T2-69. Al integrarse conviene actualizar la fila «El historial no devuelve ninguna huella» de `plan/handoff-cierre.md` y `plan/decisiones.md` (fuera del alcance de esta tarea).
