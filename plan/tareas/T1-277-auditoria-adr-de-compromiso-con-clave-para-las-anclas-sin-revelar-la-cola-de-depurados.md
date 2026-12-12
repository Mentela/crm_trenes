---
id: T1-277
titulo: Auditoría: ADR de compromiso con clave (sal o HMAC) para las anclas, sin revelar cuántos registros depurados hay al final de la cadena
etapa: 1
modulo: plataforma/auditoria
estado: lista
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

## Fuentes

- Revisión de la PR #274 (T1-213), 2026-12-10; pedido de la sesión de revisión sobre la PR #280 (T1-276): auditoría con efecto legal o seguridad no va a deuda.
- `plan/handoff-cierre.md`, sección a, fila «El historial no devuelve ninguna huella» (alternativa descartada: «compromiso con clave (HMAC o sal, pide ADR)»).
- REQ-PLA-003; técnico 9.1.4 y 9.2.5; Ley 25.326, art. 4 y 5; CLAUDE.md, «Decisiones de arquitectura».
- Verificado contra `origin/tarea/T1-213` (`23a6f7c`): `plataforma/auditoria/src/verificar.ts`, líneas 75 y 76 (`if (!seDepuraParaAlgunaAutoridad(fila.antes, fila.despues)) anclable = { secuencia: esperada, huella: fila.huella };`).

## Notas

- Creada por T1-276 (2026-12-10). Estaba como fila de la sección e del handoff; la sesión de revisión pidió sacarla de la deuda.
- **Humana:** `plataforma/auditoria` siempre lo es, pide un ADR y depende de T1-213 (humana, PR #274 sin integrar).
- Si T1-213 se integra con otro arreglo para el ancla, la tarea revisa si el metadato sigue a la vista antes de escribir el ADR.
