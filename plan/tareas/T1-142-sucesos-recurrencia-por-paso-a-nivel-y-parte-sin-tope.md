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
- **El campo `kilometro` de la respuesta.** `GET /sucesos/:id/recurrencia` devuelve hoy `kilometro`, que el OpenAPI describe como el km entero de la progresiva y el «mismo km» de la recurrencia, y que deja de ser el criterio. Se reemplaza por `toleranciaKm` (0,100: la distancia máxima, en el mismo ramal, desde el `km` del suceso, que la respuesta ya trae) en el tipo `RecurrenciaDelSuceso` (`src/aplicacion/indicadores.ts`) y en `Recurrencia` (`src/dominio/recurrencia.ts`); `kilometroDe` se borra si nadie más lo usa. Se actualizan en la misma PR: el esquema del OpenAPI (`src/http/esquemasDeIndicadores.ts`), la sección «Rutas de los indicadores, la recurrencia y la exposición de referencia» de `modulos/sucesos/SPEC.md` (habla del «mismo km entero de la progresiva» y lo deja como lectura propia a validar), las expectativas de `src/http/indicadores.test.ts` y `src/dominio/recurrencia.test.ts` sobre `kilometro` (cambian porque cambia el requisito, no para que pasen) y el texto de la web (`src/web/tablero.ts`, `recurrencia en palabras`: «a 100 m o menos del km X,XXX» en lugar de «el km X», con su test en `src/web/tablero.test.ts`).
- **Candidatos filtrados en SQL antes del límite.** Hoy la consulta de `recurrenciaDelSuceso` (`src/aplicacion/indicadores.ts`) trae todo el ramal entre el km entero y la zona del paso (`kmDesde`/`kmHasta`) y recién después `recurrencia` descarta, así que candidatos que no cuentan pueden ocupar el límite y desplazar antecedentes válidos. La consulta filtra en SQL, en el mismo ramal, `abs(s.km - km) <= 0.100` (la misma constante del dominio) **o**, si el suceso está en un paso a nivel, a `TOLERANCIA_DEL_PASO_KM` o menos del km de ese paso; el dominio sigue decidiendo el paso más cercano y que el antecedente también sea de paso a nivel. Test de integración con N inyectado bajo: N candidatos a entre 0,1 y 0,2 km del suceso, más recientes y que no cuentan (ni por km ni por paso), y N antecedentes válidos más viejos: la respuesta trae los N válidos y `truncado: false`. La consulta filtrada conserva el filtro por el alcance del usuario (`condicionDe(usuario, "leer", "s", { ramal: true })` de `src/aplicacion/comun.ts`, como las demás consultas del módulo), antes del límite. Test con un usuario restringido a una línea y un ramal (y otro de otra empresa): los antecedentes fuera de su alcance no aparecen, no cuentan para `recurrente` ni ocupan el límite.
- **Antecedentes truncados.** `recurrenciaDelSuceso` tiene un límite N de antecedentes y la consulta (ya filtrada como arriba) pide N + 1: si vienen más de N, devuelve los N primeros (en el orden de hoy) y `truncado: true`; si no, todos y `truncado: false`. `truncado` va en el tipo `RecurrenciaDelSuceso` y en el OpenAPI. Tests: con N + 1 antecedentes da N y `truncado: true`; con exactamente N da N y `truncado: false` (N se puede inyectar bajo en el test).
- **Fila del registro al corte (REQ-SUC-014).** `filaDelSucesoEnElRegistro` (`src/aplicacion/parteYRegistro.ts`) filtra `registrado_en <= corte`, como ya hace `contenidoDelRegistro`: un suceso cargado después del corte responde 422 (p. ej. `fuera-del-registro-al-corte`). Test.
- **Parte diario sin 422 permanente (REQ-SUC-018).** `contenidoDelParte` deja de responder 422 para siempre cuando hay más de `SUCESOS_MAXIMOS_DEL_PARTE` (1000) sucesos abiertos: o se pagina (con un cursor estable para el mismo día y la misma huella del parte completo), o el parte separa las novedades del día de los sucesos abiertos anteriores (que van resumidos o en una lista aparte paginada). Se elige una y se escribe en Notas por qué (el PDF del parte es de T1-72, que usa este contenido). Test con más de 1000 sucesos abiertos (o con el límite inyectado bajo) que dé el parte completo.
- **Plazo de remisión del registro semestral (REQ-SUC-014).** `DIAS_PARA_REMITIR_POR_DEFECTO` (`src/dominio/parteYRegistro.ts`, hoy 30 días corridos, T1-36) pasa a 15 días hábiles desde el cierre del semestre (`plazo: { unidad: "dias_habiles", cantidad: 15 }` en `relojDeRemision`), por analogía con contrato 8.10.1 y 8.10.2 y PETG 13.2.4 y 13.2.5 (certificado semestral de avance dentro de los 15 días hábiles posteriores al cierre). El comentario cita esos artículos y que el contrato no fija el día (pendiente en `plan/decisiones.md`). Test: el registro del semestre que cierra el 30 de junio vence el día hábil 15 posterior (con un feriado en el medio) y el aviso sale antes; el valor sigue siendo configurable.
- `pnpm verificar` pasa.

## Fuentes

- Revisiones de las PR #159 (T1-35) y #160 (T1-36), 2026-11-30.
- REQ-SUC-014, REQ-SUC-018, REQ-SUC-035; SO-PE-001 V.2.1, V.2.6 y V.3.3.7; técnico 8.4.1; contrato 8.10.1 y 8.10.2 (`docs/fuentes/hallazgos/03_PBCG_contrato_p139-200.md`, C-236); PETG 13.2.4 y 13.2.5 (`docs/fuentes/hallazgos/05_PETG_p001-060.md`, fila 130).

## Notas

- Creada por T1-139 (2026-11-30). Ajustada por la revisión de la PR #162: distancia real para el mismo km, redacción de `truncado`, el PDF queda en T1-72 y el plazo de remisión pasa a 15 días hábiles (T1-36 ya está hecha y no se edita).
- Ajustada por T1-150 (2026-12-01, revisión de la PR #171): la consulta filtrada mantiene `condicionDe` del alcance, con test de un usuario restringido.
- Ajustada por T1-150 (2026-12-01): el filtro por distancia real va en SQL antes del límite N + 1, y `kilometro` se reemplaza por `toleranciaKm` en la respuesta, el OpenAPI, `SPEC.md`, los tests HTTP y la web.
- Aclarada por T1-264 (2026-12-10, para T1-274): `concesion.registroSemestral.diasParaRemitir`, cuando se configura, cuenta en la misma unidad que el valor por omisión, días hábiles desde el cierre del semestre; `avisoDiasAntes` sigue en días corridos antes del vencimiento (`umbral.horasAntes`). El comentario de `Concesion.registroSemestral` (`src/aplicacion/comun.ts`, hoy «días corridos») se actualiza en la misma PR.
