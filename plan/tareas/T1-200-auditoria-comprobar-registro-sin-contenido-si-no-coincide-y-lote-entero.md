---
id: T1-200
titulo: Auditoría: comprobar un registro devuelve antes y después solo si la huella coincide y el lote es un entero positivo
etapa: 1
modulo: plataforma/auditoria
estado: lista
depende: [T1-182]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Seguimientos de la revisión de la PR #206 (T1-182), aplicados por delegación de Lorenzo (sesión de revisión, 2026-12-01; `plan/decisiones.md`, «Aceptadas por delegación»). En `plataforma/auditoria/src/comprobar.ts` de `origin/tarea/T1-182` (`0e97acc`):

- `comprobarRegistro` devuelve el `registro` completo, con `antes` y `despues`, también en los estados `huella-distinta` y `cadena-rota` (líneas 84 a 125). Un módulo que muestra ese contenido presenta como registro de la auditoría algo que la cadena ya no respalda.
- `opciones.lote` se usa sin validar (`opciones.lote ?? 1000`): con `0`, `leerLote` no trae filas, el recorrido corta enseguida y responde `cadena-rota` falsa; con un negativo o un decimal, la consulta falla o se comporta de forma imprevista.

## Criterio de aceptación

- Técnico 9.1.4 y 9.2.5 (registro íntegro y trazable): `antes` y `despues` salen solo con `estado: "coincide"`. En `huella-distinta` y `cadena-rota` el resultado trae la secuencia, la huella guardada en la base y el motivo, sin el contenido. El tipo `ResultadoDeComprobacion` lo expresa (no un campo opcional que el llamador pueda leer sin mirar el estado).
- `lote` tiene que ser un entero seguro ≥ 1; si no, `comprobarRegistro` lanza como con una secuencia o una huella mal formadas (error de uso). `verificarCadena` (`verificar.ts`, en `origin/desarrollo`) comparte `OpcionesDeVerificacion` y tampoco lo valida hoy: se valida igual.
- Tests con REQ-PLA-003 en el título: un registro alterado y una cadena rota antes del registro no devuelven `antes` ni `despues`; `lote` `0`, negativo y decimal lanzan; los casos que coinciden siguen devolviendo el contenido. Ningún test de T1-182 se afloja.

## Fuentes

- Revisión de la PR #206 (T1-182), seguimientos del 2026-12-01; regla de delegación de Lorenzo (`plan/decisiones.md`).
- Técnico 9.1.4 y 9.2.5; contrato 7.2.9.1 y 34.3; REQ-PLA-003; ADR 0017 (opción D).
- Código en `origin/tarea/T1-182` (`0e97acc`): `plataforma/auditoria/src/comprobar.ts` (`comprobarRegistro`, `comprobar`); no está en `origin/desarrollo` (`bb97b5c`).

## Notas

- Creada por T1-196 (2026-12-01). Humana: `plataforma/auditoria` siempre lo es, y depende de T1-182 (humana, PR #206 abierta). Si la rama de la #206 lo corrige antes de integrarse, esta tarea se cierra con la referencia al commit.
