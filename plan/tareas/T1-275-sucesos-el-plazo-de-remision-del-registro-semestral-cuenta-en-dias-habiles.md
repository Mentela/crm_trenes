---
id: T1-275
titulo: Sucesos: el plazo de remisión del registro semestral cuenta en días hábiles desde el cierre del semestre
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-36, T1-142]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

Separar de T1-142 el plazo de remisión del registro semestral, que cambia `expect` existentes y fija la unidad de un plazo con multa (100 UP por día de demora, anexo IV 5.5; REQ-SUC-014). Hoy `DIAS_PARA_REMITIR_POR_DEFECTO` (`src/dominio/parteYRegistro.ts`, línea 38) son 30 días corridos (`plazo: { unidad: "dias_corridos", cantidad: diasParaRemitir }` en `relojDeRemision`, línea 124, de T1-36). El contrato no fija el día de remisión: se toma por analogía el certificado semestral de avance (15 días hábiles posteriores al cierre).

## Criterio de aceptación

- **Plazo por omisión (REQ-SUC-014).** `DIAS_PARA_REMITIR_POR_DEFECTO` pasa a 15 días hábiles desde el cierre del semestre (`plazo: { unidad: "dias_habiles", cantidad: 15 }` en `relojDeRemision`), por analogía con contrato 8.10.1 y 8.10.2 y PETG 13.2.4 y 13.2.5 (certificado semestral de avance dentro de los 15 días hábiles posteriores al cierre). El comentario de la constante (líneas 34 a 37, hoy «30 días corridos») cita esos artículos, que el contrato no fija el día (pendiente en `plan/decisiones.md`) y que la unidad (días hábiles o corridos) queda «a validar con el asesor» (`plan/handoff-cierre.md`, sección b, en la PR #268).
- **El valor configurado cuenta en la misma unidad.** `concesion.registroSemestral.diasParaRemitir`, cuando se configura, cuenta en días hábiles desde el cierre del semestre, como el valor por omisión; `avisoDiasAntes` sigue en días corridos antes del vencimiento (`umbral: { horasAntes: avisoDiasAntes * 24 }`, línea 125). El comentario de `Concesion.registroSemestral` (`src/aplicacion/comun.ts`, líneas 31 a 35, hoy «días corridos desde el cierre del semestre (por omisión, 30)») se actualiza en la misma PR. El valor sigue siendo configurable.
- **Tests.** El registro del semestre que cierra el 30 de junio vence el día hábil 15 posterior (con un feriado en el medio) y el aviso sale antes; con `diasParaRemitir` configurado, vence el día hábil N, no el corrido.
- **Expectativas que cambian**, porque cambia el requisito y no para que pasen, en `src/http/parteYRegistro.test.ts` (verificadas contra `origin/desarrollo`, `7c22fb7`): línea 294 (la respuesta del registro: `remision.vence` al 2027-09-30 y `avisoDesde` al 2027-09-20, con el comentario de la 293); líneas 466 a 476 (test «REQ-SUC-014: el reloj de remisión avisa antes de la fecha configurada y al vencer»: las fechas de `correr` y el `vence` de la 472, 30 días corridos al 2027-09-30, que usan las 473 a 476); y 491 a 493 (test «REQ-SUC-014: la fecha de remisión es configurable», 15 días al 2027-09-15). La línea 250 es el vencimiento de una medida correctiva y no depende del plazo. La PR lo dice y lo revisa una persona.
- Nada cambia fuera de `modulos/sucesos`. `pnpm verificar` pasa.

## Fuentes

- Sesión de revisión de la PR #265 sobre `0810d8b` (2026-12-10), por delegación de Lorenzo: separa esta viñeta de T1-142.
- REQ-SUC-014 ([plan/requisitos/SUC.md](../requisitos/SUC.md), «Interpretación: validar con el asesor»); técnico 8.4.1; contrato 7.6.5.1; anexo IV 5.5; contrato 8.10.1 y 8.10.2 (`docs/fuentes/hallazgos/03_PBCG_contrato_p139-200.md`, C-236); PETG 13.2.4 y 13.2.5 (`docs/fuentes/hallazgos/05_PETG_p001-060.md`, fila 130).
- Verificado contra `origin/desarrollo` (`7c22fb7`): `src/dominio/parteYRegistro.ts` (líneas 34 a 38, 124 y 125), `src/aplicacion/comun.ts` (líneas 31 a 35) y `src/http/parteYRegistro.test.ts` (líneas 250, 293, 294, 466 a 476 y 491 a 493).

## Notas

- Creada por el ajuste de la revisión de la PR #265 sobre 0810d8b (2026-12-10), por delegación de Lorenzo: es la viñeta «Plazo de remisión del registro semestral» de T1-142 y su nota «Aclarada por T1-264», sin cambios de fondo, con las líneas vueltas a verificar (la 250 no depende del plazo; la 294 sí).
- **Humana:** cambia `expect` existentes y fija la unidad de un plazo con multa, a validar con el asesor. Por la instrucción 9 de T0-30 ninguna automática depende de ella: dependen T1-274, T1-177 y T1-271, las tres humanas.
- **Orden con T1-142 (mismo módulo):** depende de T1-142 porque las dos tocan `src/aplicacion/parteYRegistro.ts` y `src/http/parteYRegistro.test.ts` (T1-142, la fila del registro al corte y el parte diario). Al revés, T1-142 y lo que depende de ella (T1-153 y T1-155) esperarían a una tarea que aguarda al asesor.
