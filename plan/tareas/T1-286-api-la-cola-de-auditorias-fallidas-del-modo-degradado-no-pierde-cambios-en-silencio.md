---
id: T1-286
titulo: API: la cola de auditorías fallidas del modo degradado no pierde cambios en silencio (contenido en el log, último intento al cerrar, tope y errores permanentes)
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-278]
requisitos: [REQ-STC-002]
requiere_humano: true
---

## Objetivo

Cumplir las condiciones de la decisión delegada del 2026-12-14 «Cola en memoria de las auditorías fallidas del modo degradado» (`plan/decisiones.md`, «Aceptadas por delegación»; handoff sección a), que la PR #297 (T1-278) no cumple: la cola en memoria se acepta solo si **la pérdida no es silenciosa** (contrato 7.7.2; técnico 9.1.4).

En `origin/tarea/T1-278` (`c3b077c`), `apps/api/src/modoDegradado.ts`: la cola `pendientes` (línea 167) no tiene tope; `auditarPendientes` (197 a 203) reintenta cualquier error, también uno permanente, así que ese cambio bloquea la cola para siempre; el `log.error` del fallo (234 a 237) trae solo `cambiosPendientes: pendientes.length`, sin el contenido del cambio; y nada intenta auditar la cola al cerrar la API: lo pendiente se pierde con el proceso. Las Notas de T1-278 («Límites conocidos») dicen además que «la cola crece a lo sumo un elemento por evaluación con cambio», sin tope.

## Criterio de aceptación

Tests con `REQ-STC-002` en el título, contra PostgreSQL real (el fallo de la auditoría se provoca como en `modoDegradado.test.ts` de T1-278):

1. **Contenido en el log:** cada fallo de la auditoría deja un `log.error` con el contenido completo de cada cambio pendiente (`momento`, `evaluadoEn` y `lineasDegradadas` con línea, motivo y detalle), no solo la cantidad.
2. **Último intento al cerrar:** al cerrar la API (el `onClose` de Fastify o el cierre que use la composición) se intenta auditar la cola una vez más; lo que quede sin auditar se loguea completo con `log.error`. Test: con un cambio pendiente y la base de vuelta, el cierre lo audita; con la base caída, el cierre lo loguea completo y termina (no se cuelga ni lanza).
3. **Tope con fusión:** la cola tiene un tope (constante con nombre y su porqué en el comentario). Al llegar a él se conservan el primer y el último cambio pendientes, los intermedios se fusionan y se loguean completos con `log.error`; la cola no crece sin límite. Test: superado el tope, la cola queda en el tope, conserva el primero y el último, y el log trae los fusionados.
4. **Errores permanentes:** un error que no es de conexión (por ejemplo, una violación de restricción o un `22xxx`/`23xxx` de PostgreSQL; la clasificación queda escrita en el código) saca el cambio de la cola y lo loguea completo con `log.error`; los siguientes se siguen auditando. Un error de conexión deja el cambio en la cola, como hoy.
5. **ADR 0019 §3:** una nota dice que los cambios posteriores al arranque que no se pudieron auditar esperan en una cola en memoria con las condiciones 1 a 4, y que el registro de respaldo es el log (decisión del 2026-12-14).
6. **Notas de T1-278:** «Límites conocidos» se corrige (la cola tiene tope y fusión; lo que no se audita queda en el log).
7. Ningún test existente cambia ni se afloja. `pnpm verificar` pasa.

## Fuentes

- Decisión del 2026-12-14 «Cola en memoria de las auditorías fallidas del modo degradado» (`plan/decisiones.md`; `plan/handoff-cierre.md`, sección a), revisión de la PR #297 por delegación de Lorenzo.
- Contrato 7.7.2; técnico 9.1.4; REQ-STC-002; [ADR 0019](../../docs/adr/0019-modo-degradado-del-stc-en-el-arranque.md), punto 3 de la Decisión.
- `origin/tarea/T1-278` (`c3b077c`, PR #297): `apps/api/src/modoDegradado.ts` (líneas 167, 170 a 180, 197 a 203 y 222 a 239) y las Notas de [T1-278](T1-278-api-el-cambio-del-modo-degradado-que-no-se-pudo-auditar-se-reintenta-hasta-quedar-auditado.md) («Hecho» y «Límites conocidos»).

## Notas

- Creada el 2026-12-14 por [T1-282](T1-282-plan-seguimientos-de-la-revision-de-294-295-y-297.md), a partir de la revisión de la propia T1-282: las filas de la decisión daban la nota del ADR por hecha en la #297, y la rama no la tiene.
- **Humana:** depende de T1-278 (PR #297), humana y sin integrar (instrucción 9 de T0-30), y toca la auditoría del STC. Ninguna tarea automática depende de esta.
- **Alternativa:** si la #297 incorpora los puntos 1 a 6 antes de integrarse, esta tarea se cierra citando la PR. Mientras ninguna de las dos los cumpla, la decisión del 2026-12-14 no está cumplida: la #297 no debería integrarse sin esta tarea en curso.
- El punto 5 toca `docs/adr/0019`, que documenta `apps/api/src/modoDegradado.ts`; no es otro módulo de código.
