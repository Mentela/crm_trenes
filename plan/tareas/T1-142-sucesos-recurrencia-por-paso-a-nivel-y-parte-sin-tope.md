---
id: T1-142
titulo: Sucesos: recurrencia por paso a nivel en los dos sucesos, fila del registro al corte y parte diario sin tope
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-35, T1-36, T1-141]
requisitos: []
requiere_humano: false
---

## Objetivo

Cerrar lo que encontraron las revisiones de las PR #159 (T1-35, indicadores y recurrencia) y #160 (T1-36, parte diario y registro semestral). Sigue a T1-141 (mismo módulo, mismas consultas al corte) para no pisarse.

## Criterio de aceptación

- **Recurrencia por paso a nivel (REQ-SUC-035; SO-PE-001 V.3.3.7).** `recurrencia` (`src/dominio/recurrencia.ts`) solo suma el motivo `paso_a_nivel` si el antecedente también cumple `enUnPasoANivel` (hoy alcanza con que lo cumpla el suceso revisado). Test de dominio: un antecedente en el mismo paso que no es de paso a nivel (p. ej. un descarrilamiento a 50 m) no cuenta por el paso (sí por km, si corresponde).
- **Recurrencia en el mismo km por distancia real (SO-PE-001 V.2.1 y V.2.6).** Dos sucesos cuentan como del mismo km si están en el mismo ramal y |km_a − km_b| ≤ 0,100 km, en lugar de comparar el km entero de la progresiva (`kilometroDe`, `src/dominio/recurrencia.ts`), que separa 0,999 de 1,001 y junta 1,001 con 1,999. Es la opción conservadora (no agrupa sucesos que están a casi un km y no separa los que están a metros) y queda pendiente en `plan/decisiones.md`. La tolerancia es una constante con su cita. Tests de dominio: 1,950 y 2,040 del mismo ramal cuentan (antes no); 1,001 y 1,999 no cuentan (antes sí); 0,100 exacto cuenta; mismo km en otro ramal no cuenta.
- **Antecedentes truncados.** `recurrenciaDelSuceso` (`src/aplicacion/indicadores.ts`) tiene un límite N de antecedentes y la consulta pide N + 1: si vienen más de N, devuelve los N primeros (en el orden de hoy) y `truncado: true`; si no, todos y `truncado: false`. `truncado` va en el tipo `RecurrenciaDelSuceso` y en el OpenAPI. Tests: con N + 1 antecedentes da N y `truncado: true`; con exactamente N da N y `truncado: false` (N se puede inyectar bajo en el test).
- **Fila del registro al corte (REQ-SUC-014).** `filaDelSucesoEnElRegistro` (`src/aplicacion/parteYRegistro.ts`) filtra `registrado_en <= corte`, como ya hace `contenidoDelRegistro`: un suceso cargado después del corte responde 422 (p. ej. `fuera-del-registro-al-corte`). Test.
- **Parte diario sin 422 permanente (REQ-SUC-018).** `contenidoDelParte` deja de responder 422 para siempre cuando hay más de `SUCESOS_MAXIMOS_DEL_PARTE` (1000) sucesos abiertos: o se pagina (con un cursor estable para el mismo día y la misma huella del parte completo), o el parte separa las novedades del día de los sucesos abiertos anteriores (que van resumidos o en una lista aparte paginada). Se elige una y se escribe en Notas por qué (el PDF del parte es de T1-72, que usa este contenido). Test con más de 1000 sucesos abiertos (o con el límite inyectado bajo) que dé el parte completo.
- **Plazo de remisión del registro semestral (REQ-SUC-014).** `DIAS_PARA_REMITIR_POR_DEFECTO` (`src/dominio/parteYRegistro.ts`, hoy 30 días corridos, T1-36) pasa a 15 días hábiles desde el cierre del semestre (`plazo: { unidad: "dias_habiles", cantidad: 15 }` en `relojDeRemision`), por analogía con contrato 8.10.1 y 8.10.2 y PETG 13.2.4 y 13.2.5 (certificado semestral de avance dentro de los 15 días hábiles posteriores al cierre). El comentario cita esos artículos y que el contrato no fija el día (pendiente en `plan/decisiones.md`). Test: el registro del semestre que cierra el 30 de junio vence el día hábil 15 posterior (con un feriado en el medio) y el aviso sale antes; el valor sigue siendo configurable.
- `pnpm verificar` pasa.

## Fuentes

- Revisiones de las PR #159 (T1-35) y #160 (T1-36), 2026-11-30.
- REQ-SUC-014, REQ-SUC-018, REQ-SUC-035; SO-PE-001 V.2.1, V.2.6 y V.3.3.7; técnico 8.4.1; contrato 8.10.1 y 8.10.2 (`docs/fuentes/hallazgos/03_PBCG_contrato_p139-200.md`, C-236); PETG 13.2.4 y 13.2.5 (`docs/fuentes/hallazgos/05_PETG_p001-060.md`, fila 130).

## Notas

- Creada por T1-139 (2026-11-30). Ajustada por la revisión de la PR #162: distancia real para el mismo km, redacción de `truncado`, el PDF queda en T1-72 y el plazo de remisión pasa a 15 días hábiles (T1-36 ya está hecha y no se edita).
