---
id: T1-253
titulo: Bienes: la fecha del acta de constatación no es anterior a la del reclamo ni a la del Acta de TdP
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-175, T1-252]
requisitos: [REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #248 (T1-175), sesión del 2026-12-09. `validarConstatacion` (`modulos/bienes/src/dominio/constatacion.ts`, rama `origin/tarea/T1-175`, `9ec81b5`, líneas 62 a 67) solo rechaza una `fechaDeConstatacion` inválida o futura. Acepta un acta fechada antes del reclamo que respalda o antes del Acta de Toma de Posesión, desde la que corren los 2 años del escudo (contrato 9.6.7) y que fija el inventario de inicio con el que se compara (contrato 5.4.2). Un acta así no puede constatar el estado del bien en el reclamo.

## Criterio de aceptación

- Adjuntar el acta de constatación con una `fechaDeConstatacion` anterior a la `fecha` del reclamo da 422 `constatacion-incompleta` con la falta en el campo `fechaDeConstatacion` (junto con las demás faltas, como hoy), y no sube nada al almacén.
- Lo mismo con una fecha anterior a la del Acta de TdP de la línea (`fechaDelActa` del inventario inicial congelado, `lineaDeBase`). Si la línea todavía no tiene inventario inicial congelado, solo se compara con la fecha del reclamo, y la respuesta no inventa una TdP.
- La misma fecha que la del reclamo o que la TdP se acepta (el límite es inclusivo). Las fechas se comparan como fechas argentinas (`fechaArgentina`/`aFechaArgentina` de `dominio/bienes.ts`).
- La regla vive en `dominio/` (pura, con las dos fechas como entrada) y cita su artículo en el código: contrato 9.6.7 (los 2 años y el inventario de inicio desde la TdP), 5.4.2 (Acta de TdP) y anexo IV 7 (el acta de constatación lleva lugar, fecha y hora de lo constatado).
- Tests con REQ-BIE-007 en el título: en `dominio/constatacion.test.ts` (anterior al reclamo, anterior a la TdP, igual a cada una, sin TdP) y en `http/constatacionDelReclamo.test.ts` (422 por la API con el almacén sin subidas). Los tests de T1-175 siguen pasando sin aflojarse. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #248 (T1-175), 2026-12-09.
- Contrato 9.6.7 (`docs/fuentes/hallazgos/04_PBCG_contrato_p201-279.md`, línea 63, p. 208) y 5.4.2; anexo IV 7, paso 1 (misma fuente, línea 546, p. 278: el acta de constatación con «lugar, fecha y hora»); anexo IV 5, regla general («en los términos de la cláusula 9.6.7»); REQ-BIE-007.
- Verificado contra `origin/tarea/T1-175` (`9ec81b5`): `modulos/bienes/src/dominio/constatacion.ts` (`validarConstatacion`, líneas 36 a 75), `src/aplicacion/constatacionDelReclamo.ts` (`adjuntarActaDeConstatacion`, línea 159) y `src/aplicacion/reclamos.ts` (`fechaDelActa` de la línea de base, línea 297).

## Notas

- Creada por T1-251 (2026-12-09).
- El pliego no dice en ningún artículo que la fecha del acta de constatación no pueda ser anterior al reclamo o a la TdP: `docs/fuentes/` solo fija que el acta lleva su fecha (anexo IV 7; anexo 6 §5.2 del PBCG, `02_PBCG_p076-138_y_p280-292.md`, H-22) y que el escudo y la línea de base corren desde la TdP (9.6.7). La regla se infiere de esos artículos. «Interpretación: validar con el asesor».
- `requiere_humano: true` (opción conservadora): decide qué actas respaldan el escudo del 9.6.7 (efecto legal) y depende de T1-175, humana.
- Depende de T1-252 (revisión de la PR #256): las dos tocan `modulos/bienes/src/aplicacion/constatacionDelReclamo.ts` y así no se toman en paralelo.
- Plan (2026-12-15, variante autónoma): 1) tests de dominio en `dominio/constatacion.test.ts` (anterior al reclamo, anterior a la TdP, igual a cada una, sin TdP, fechas argentinas); 2) regla pura `faltaPorFechaAnterior` en `dominio/constatacion.ts` y `validarConstatacion` con un tercer parámetro opcional `limites` (las llamadas de T1-175 siguen iguales); 3) test por la API en `http/constatacionDelReclamo.test.ts`; 4) `adjuntarActaDeConstatacion` pasa la fecha del reclamo y la `fechaDelActa` de su línea de base.
- Hecho: `faltaPorFechaAnterior(fecha, { fechaDelReclamo, fechaDeLaTdp })` compara como fechas argentinas (`aFechaArgentina`), con límite inclusivo, e informa el límite más tardío; sin inventario inicial congelado (`fechaDeLaTdp: null`) solo compara con el reclamo y el mensaje no nombra una TdP. Cita contrato 9.6.7, 5.4.2 y anexo IV 7 y marca la interpretación. `adjuntarActaDeConstatacion` la valida antes de subir nada (422 `constatacion-incompleta` junto con las demás faltas) y la repite con la fila del reclamo tomada, antes de subir, por si entre medio cambió el bien (y con él la TdP) o se congeló el inventario inicial.
- La TdP que se usa es la `fechaDelActa` de la línea de base del bien del reclamo (`evaluacion.fechaDelActa`, la misma con la que se califica el reclamo).
- REQ-BIE-007 ya estaba en `Estado: hecho`; no se cambió.
- Revisión: no había herramienta de subagentes en esta sesión; la revisión con el rol `revisor-codigo` se hizo en el mismo contexto sobre el diff. Sin problemas críticos ni altos; la segunda comprobación dentro de la transacción (carrera con la edición del bien) no tiene test propio.
