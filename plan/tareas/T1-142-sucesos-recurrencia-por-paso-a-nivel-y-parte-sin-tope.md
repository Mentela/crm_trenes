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
- **Antecedentes truncados.** `recurrenciaDelSuceso` (`src/aplicacion/indicadores.ts`) limita los candidatos que trae y la respuesta informa `truncado: true` cuando hay más que el límite (en el tipo `Recurrencia` o en `RecurrenciaDelSuceso` y en el OpenAPI). Test con más antecedentes que el límite.
- **Fila del registro al corte (REQ-SUC-014).** `filaDelSucesoEnElRegistro` (`src/aplicacion/parteYRegistro.ts`) filtra `registrado_en <= corte`, como ya hace `contenidoDelRegistro`: un suceso cargado después del corte responde 422 (p. ej. `fuera-del-registro-al-corte`). Test.
- **Parte diario sin 422 permanente (REQ-SUC-018).** `contenidoDelParte` deja de responder 422 para siempre cuando hay más de `SUCESOS_MAXIMOS_DEL_PARTE` (1000) sucesos abiertos: o se pagina (con un cursor estable para el mismo día y la misma huella del parte completo), o el parte separa las novedades del día de los sucesos abiertos anteriores (que van resumidos o en una lista aparte paginada). Se elige una, se escribe en Notas por qué y se refleja en el PDF del parte. Test con más de 1000 sucesos abiertos (o con el límite inyectado bajo) que dé el parte completo.
- `pnpm verificar` pasa.

## Fuentes

- Revisiones de las PR #159 (T1-35) y #160 (T1-36), 2026-11-30.
- REQ-SUC-014, REQ-SUC-018, REQ-SUC-035; SO-PE-001 V.3.3.7; técnico 8.4.1.

## Notas

- Creada por T1-139 (2026-11-30).
