---
id: T1-274
titulo: Sucesos: lectura compartida del plazo y el aviso del registro semestral desde el entorno, para la API y el worker
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-275]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

Parte de `modulos/sucesos` del seguimiento «plazo del registro semestral en la API» (T1-271), separada por la regla «un solo módulo por tarea». El plazo y el aviso de la remisión del registro semestral (`concesion.registroSemestral`, `Concesion` en `src/aplicacion/comun.ts`, línea 35) los usan la tarea del worker (`crearTareaDeRemisionDelRegistro`, `src/worker.ts`, línea 154, por `avisarRemisionDelRegistro` en `src/aplicacion/alertasDeRemision.ts`, línea 122) y la pantalla del registro en la API (`src/aplicacion/parteYRegistro.ts`, línea 390), los dos por `opcionesDeRemision` (línea 47). Si cada app leyera las variables con su propio código, un cambio en una (unidad, validación) dejaría a la API y al worker con plazos distintos para un plazo con multa (100 UP por día de demora, REQ-SUC-014). Esta tarea pone la lectura y la validación en un solo lugar, el módulo dueño de la regla, para que T1-177 (worker) y T1-271 (API) la usen sin duplicarla.

## Criterio de aceptación

- Una función pura en `modulos/sucesos` (por ejemplo `registroSemestralDesdeEntorno(entorno: Record<string, string | undefined>)` en `src/configuracion.ts`) que lee `CONCESION_REGISTRO_DIAS_PARA_REMITIR` y `CONCESION_REGISTRO_AVISO_DIAS_ANTES` y devuelve `{ registroSemestral?: Concesion["registroSemestral"]; problemas: string[] }`, es decir `{ diasParaRemitir?: number; avisoDiasAntes?: number }` (`src/aplicacion/comun.ts`, línea 35), la forma que lee `opcionesDeRemision`. No devuelve un `plazo: { unidad, cantidad }`: ese lo arma `relojDeRemision` por dentro (`src/dominio/parteYRegistro.ts`, línea 124). Si T1-275 cambia la forma de `Concesion.registroSemestral`, la función devuelve la nueva.
  - **Unidades:** `CONCESION_REGISTRO_DIAS_PARA_REMITIR` va en la misma unidad que el plazo por omisión que deje T1-275 en `relojDeRemision`: **días hábiles** desde el cierre del semestre (T1-275 pasa el plazo a `dias_habiles` y el valor configurado cuenta igual; ver sus Notas). `CONCESION_REGISTRO_AVISO_DIAS_ANTES` va en días corridos antes del vencimiento (`umbral: { horasAntes: avisoDiasAntes * 24 }`, línea 125). Si al implementar `relojDeRemision` cuenta otra unidad, la función y su comentario siguen a `relojDeRemision`, no a esta nota, y se anota en Notas.
  - **«Aviso menor que el plazo»** se valida comparando los dos números tal como vienen (`avisoDiasAntes < diasParaRemitir`). Como un día hábil nunca es más corto que uno corrido, el plazo en días corridos es siempre mayor o igual que el número de días hábiles, así que la comparación es la estricta: nunca acepta un aviso que caiga antes del cierre del semestre.
  - Ausentes (o vacías) las dos, `registroSemestral` queda ausente y rige el valor por omisión del módulo. Una sola presente: la otra toma el valor por omisión del módulo, y la regla del aviso se valida contra el plazo resultante.
  - Inválidas (no enteras, cero o negativas, o un aviso mayor o igual que el plazo): un problema por variable, con el nombre de la variable al principio, como los de `CONCESION_*` en `apps/worker/src/configuracionDeLosModulos.ts` (líneas 55 a 89). La función no lanza: las apps suman los problemas a los suyos.
  - El comentario cita técnico 8.4.1, contrato 7.6.5.1 y anexo IV 5.5 (100 UP por día de demora), y que la fecha de remisión es interpretación («validar con el asesor», REQ-SUC-014).
- Se exporta desde `src/worker.ts` (para T1-177) y desde `src/http/index.ts` (para T1-271), la misma función, sin copia. No va en `src/contratos.ts` (su comentario lo limita a tipos y constantes, sin implementación). No se agrega una entrada nueva a `package.json`.
- Tests unitarios (REQ-SUC-014 en el título): sin variables; con las dos válidas; con una sola; con cada valor inválido, el problema nombra la variable; uno que fije la unidad (con `CONCESION_REGISTRO_DIAS_PARA_REMITIR=15`, lo que devuelve pasado por `opcionesDeRemision` y `relojDeRemision` vence el día hábil 15 posterior al cierre del semestre, con un fin de semana en el medio, y no el día corrido 15); y que lo que devuelve, pasado como `concesion.registroSemestral`, da en `opcionesDeRemision` el mismo plazo y aviso que el test «REQ-SUC-014: la fecha de remisión es configurable» de `src/http/parteYRegistro.test.ts` (línea 481), sin tocar ese test.
- Nada cambia fuera de `modulos/sucesos`; ningún test existente se afloja. `pnpm verificar` pasa.

## Fuentes

- Seguimiento de la sesión de revisión del 2026-12-10 (por delegación de Lorenzo) sobre el plazo del registro semestral en la API: `plan/handoff-cierre.md`, sección d, fila «Plazo del registro semestral en la API» (en la PR #268); T1-177, Notas (línea 31).
- Técnico 8.4.1; contrato 7.6.5.1; anexo IV 5.5; [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-014).
- Verificado contra `origin/desarrollo` (`7c22fb7`): `modulos/sucesos/src/aplicacion/comun.ts` (línea 35), `src/aplicacion/parteYRegistro.ts` (líneas 47 a 50 y 390), `src/aplicacion/alertasDeRemision.ts` (línea 122), `src/worker.ts` (líneas 146 a 167), `src/contratos.ts` (líneas 1 a 4), `src/http/parteYRegistro.test.ts` (líneas 481 a 494) y `apps/worker/src/configuracionDeLosModulos.ts`.

## Notas

- Creada por T1-264 (2026-12-10), al separar de T1-271 lo que toca `modulos/sucesos`.
- **Por qué en el módulo y no en un paquete de `plataforma`:** la regla (qué es un plazo válido, que el aviso sea menor que el plazo, la unidad que deje T1-275) es del dominio de sucesos; las apps solo pasan el entorno. Es el patrón de `@crm/archivos` (`configuracionDesdeEntorno`, que la API importa en `apps/api/src/configuracionDeLosModulos.ts`, líneas 5 a 10), aplicado a un módulo. Si la revisión lo ve como decisión de arquitectura (la interfaz de los módulos, ADR 0010), se escribe el ADR `Propuesta` y la tarea pasa a `bloqueada`.
- Ajustada por la revisión de la PR de T1-264 (2026-12-10): el valor de retorno es la forma de `Concesion.registroSemestral` (`{ diasParaRemitir, avisoDiasAntes }`), no un `plazo`; se fijan las unidades, cómo se valida el aviso contra el plazo y un test que fija la unidad.
- ~~**Automática:** solo agrega una función y sus tests; no cambia `expect` existentes ni depende de humanas (T1-142 es automática). Dependen de ella T1-177 (automática) y T1-271 (humana).~~ Reemplazada por la nota siguiente.
- Las variables no se documentan en `.env.example` (archivo de control): quedan en la sección c del handoff (en la PR #268), con las otras `CONCESION_*`.
- **Ajuste de la revisión de la PR #265 sobre 5d9c5c5 (2026-12-10), por delegación de Lorenzo:** pasa a `requiere_humano: true`. T1-142 pasó a humana (contar el plazo en días hábiles cambia `expect` de `src/http/parteYRegistro.test.ts`, líneas 473 a 476 (el `vence` en la 472) y 491 a 493), y por el ADR 0012 (consecuencias) y la instrucción 9 de T0-30 una tarea que depende de una humana es humana. Dependen de esta T1-177 y T1-271, las dos humanas. La unidad de `CONCESION_REGISTRO_DIAS_PARA_REMITIR` sigue a la de T1-142 y queda «a validar con el asesor» (`plan/handoff-cierre.md`, sección b, en la PR #268).
- **Ajuste de la revisión de la PR #265 sobre 0810d8b (2026-12-10), por delegación de Lorenzo:** el plazo del registro semestral en días hábiles salió de T1-142 a una tarea humana propia, T1-275 (`modulos/sucesos`), y esta depende ahora de T1-275 en lugar de T1-142 (T1-275 depende de T1-142, así que el orden en el módulo no cambia). Las menciones de T1-142 en el criterio y en Notas pasan a T1-275 (la unidad del valor configurado y la forma de `Concesion.registroSemestral` las deja T1-275). Sigue `requiere_humano: true`: depende de T1-275, humana. El test «REQ-SUC-014: la fecha de remisión es configurable» (`src/http/parteYRegistro.test.ts`, línea 481 en `7c22fb7`) lo cambia T1-275 (sus `expect` de las líneas 491 a 493); esta compara contra ese test tal como lo deje T1-275, sin tocarlo.
