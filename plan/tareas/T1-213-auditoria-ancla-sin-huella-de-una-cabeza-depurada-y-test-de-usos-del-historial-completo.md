---
id: T1-213
titulo: Auditoría: el ancla no publica la huella de una cabeza depurada y el test de usos del historial cubre lo que falta
etapa: 1
modulo: plataforma/auditoria
estado: lista
depende: [T1-187]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Seguimientos bajos de la revisión de la PR #214 (T1-187), sesión del 2026-12-02:

- **`anclarCabeza` publica la huella de una cabeza depurada.** T1-187 decide que el historial no muestra la `huella` de un registro depurado (un pedido de otra autoridad, sin `motivo` ni `solicitante`) ni la `huellaAnterior` del que le sigue: con SHA-256 sin sal y el resto del contenido a la vista, un motivo previsible se confirma por fuerza bruta (`plan/decisiones.md`, «Aceptadas por delegación», fila «Huella de un registro depurado en el historial»). Pero `anclarCabeza` (`plataforma/auditoria/src/verificar.ts`) publica `{ secuencia, huella }` de la cabeza de la cadena tal cual: si la cabeza es un registro que el historial depura, el ancla publicada (a la CNRT, por ejemplo) es la huella que el historial esconde.
- **El test de usos de `historialDelModulo` tiene huecos.** `historial-usos.test.ts` (rama de T1-187) recorre `modulos/*/src` con el AST de TypeScript y exige el literal del propio módulo, pero no cubre un nombre armado en tiempo de ejecución, un `export *` que reexporte `historialDelModulo`, un acceso por `Object.values` (o por índice) sobre el espacio de nombres de `@crm/auditoria`, ni `apps/`.

## Criterio de aceptación

- `anclarCabeza` no publica la huella de un registro que `historialDelModulo` depuraría para alguna autoridad: la tarea elige cómo (por ejemplo, anclar el último registro que no se depura, o publicar el ancla solo hacia quien puede ver ese contenido) y lo documenta en `SPEC.md` con la cita (Ley 25.326, art. 4 y 5; técnico 9.1.4). La verificación con anclajes (`verificarCadena`, `comprobarRegistro`) sigue funcionando con el ancla nueva. Si la solución cambia qué se publica o cómo lo verifica la CNRT (por ejemplo, sal o HMAC en la huella), es una decisión de arquitectura: ADR `Propuesta` y la tarea pasa a `bloqueada`.
- `historial-usos.test.ts` también falla ante: un `historialDelModulo(nombre)` con un argumento que no es un literal (variable, plantilla con sustituciones, concatenación); un `export *` de `@crm/auditoria` desde un módulo; un acceso por `Object.values`, `Object.entries` o índice a un espacio de nombres importado de `@crm/auditoria`; y un uso desde `apps/` (que no tiene módulo propio: ahí no se admite ninguno, salvo que la tarea documente un caso legítimo). Cada caso con su ejemplo en el test, como los que ya tiene.
- Tests con REQ-PLA-003 en el título: cabeza depurada, el ancla no publica su huella; cabeza no depurada, igual que hoy. Ningún test existente se afloja.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #214 (T1-187), sesión del 2026-12-02: dos seguimientos bajos.
- REQ-PLA-003; técnico 9.1.4 y 9.2.5; Ley 25.326, art. 4 y 5; CLAUDE.md (un módulo no lee datos de otro).
- Verificado contra `origin/desarrollo` (`91b15b7`): `plataforma/auditoria/src/verificar.ts` (`anclarCabeza`). En `origin/tarea/T1-187` (`ba10156`): `src/historial.ts` (`historialDelModulo`, `depurado`) y `src/historial-usos.test.ts` (recorre solo `modulos/*/src`).

## Notas

- Creada por T1-209 (2026-12-02). Humana: `plataforma/auditoria` siempre lo es, y depende de T1-187 (humana, PR #214 abierta), que trae el historial y el test de usos.
- Va aparte de T1-212 porque esa no necesita el historial depurado; las dos tocan `SPEC.md`: la segunda se rebasa sobre la primera.
