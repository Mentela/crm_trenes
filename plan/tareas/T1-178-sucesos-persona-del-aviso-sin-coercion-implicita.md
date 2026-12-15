---
id: T1-178
titulo: Sucesos: conductor y jefe de tren vacíos, 0 o false con un comportamiento explícito y testeado
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: []
requisitos: [REQ-SUC-001]
requiere_humano: false
---

## Objetivo

T1-173 (PR #193) dejó la persona del aviso (`persona` en `src/http/esquemasDeSucesos.ts`) como `type: ["object", "null"]`. La API valida con el ajv por omisión de Fastify (`coerceTypes: "array"`; `apps/api/src/app.ts` no lo cambia), que convierte `""`, `0` y `false` en `null` cuando el tipo admite `null`: un `conductor: ""`, `0` o `false` responde 201 sin persona y el dato queda faltante, en vez de 400. Comprobado con Fastify del repo (`""`, `0` y `false` pasan como `null`; `"x"`, `7` y `true` dan 400). El test de T1-173 «una persona que no es objeto ni null sigue dando 400» prueba `"Juan Pérez"`, `7`, `true` y un arreglo, pero no esos tres valores. Lo marcó la revisión de la PR #193 (bajo).

## Criterio de aceptación

- Se elige y se escribe en Notas uno de los dos comportamientos, igual en el alta y en la edición, para `conductor` y `jefeTren`:
  - aceptar `""`, `0` y `false` como `null` (lo que hace hoy), escrito en el comentario y en la `description` del esquema (que sale en el OpenAPI); o
  - rechazarlos con 400 sin depender de la coerción (por ejemplo, `anyOf` de un objeto cerrado y `const: null`, que ajv no convierte), con el mismo `errores[]` con `campo` `/conductor` o `/jefeTren`.
- Tests con REQ-SUC-001 en el título en `src/http/personasDelAviso.test.ts` o uno nuevo: `""`, `0` y `false` en cada campo, en el alta y en la edición, con la respuesta del comportamiento elegido; si se aceptan, no se guarda persona reservada (Ley 25.326) y el dato queda faltante de los once (contrato 24.3.1), como con `null`; si se rechazan, no se guarda el suceso.
- El cuerpo que arma la pantalla del aviso nuevo con los campos vacíos sigue pasando el esquema (test de T1-173). Ningún test existente se afloja.
- No se cambia la configuración de ajv de `apps/api` (fuera del módulo; ver `plan/decisiones.md`, pendientes).

## Fuentes

- Revisión de la PR #193 (T1-173), tanda del 2026-12-01: hallazgo bajo.
- Contrato 24.3.1 (los once datos del aviso); Ley 25.326 (datos personales reservados); [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-001).

## Notas

- Creada por T1-174 (2026-12-01).
- Comportamiento elegido (T1-178, 2026-12-15): **se aceptan `""`, `0` y `false` como `null`**, igual en el alta y en la edición, para `conductor` y `jefeTren`. En el alta no se guarda persona reservada (Ley 25.326) y el dato 3 queda faltante de los once (contrato 24.3.1); en la edición valen lo mismo que ausente y no borran la persona cargada.
- Por qué no el rechazo con 400 (la opción más conservadora): el comportamiento actual está fijado fuera del módulo. `apps/web/src/onceDatosDePrueba.test.ts` exige que la API real y la de prueba del e2e respondan 201 con `""`, `0`, `false`, `[""]`, `[0]` y `[false]` en el conductor («por la coerción del esquema "", 0 y false valen null en las dos»), y compara el esquema del alta propiedad por propiedad, `description` incluida, con la réplica de `apps/web/e2e/esquema-del-aviso-de-prueba.ts`. Rechazar (con `anyOf` y `const: null`, o con un `preValidation`) rompería ese test y obligaría a tocar `apps/web` y a cambiar un test existente; el `anyOf` además da tres errores en `errores[]` (las dos ramas y el `anyOf`) y rompe «una persona que no es objeto ni null sigue dando 400» y el test del OpenAPI (`type: ["object","null"]`) de T1-173. Aceptarlas no pierde datos: el resultado es el mismo que con `null` (dato faltante, sin «informado» hasta completarlo o marcarlo «no aplica»). La pantalla del aviso nuevo manda `null` con los campos vacíos (test de T1-173, sigue en verde).
- Dónde queda escrito: comentario de `persona` en `modulos/sucesos/src/http/esquemasDeSucesos.ts` y la constante `PERSONAS_VACIAS`, que se suma a la `description` de las rutas `POST /sucesos` y `PATCH /sucesos/{id}` (sale en el OpenAPI). La `description` del esquema de `persona` no se cambió porque la réplica de `apps/web` la compara textual: si se quiere ahí también, hace falta una tarea de `apps/web` que actualice la réplica a la vez.
- Tests (REQ-SUC-001) en `modulos/sucesos/src/http/personasDelAviso.test.ts`, describe «conductor y jefe de tren vacíos, 0 o false»: alta con cada valor en cada campo y en los dos (201, dato faltante, sin filas en `personas_del_suceso`); alta con uno vacío y el otro cargado (se guarda solo el cargado; el dato sigue faltante porque hacen falta los dos); edición sobre un aviso con personas (200, las filas quedan intactas) y sobre uno sin personas (dato faltante, `informar` da 422); OpenAPI del alta y la edición con la regla en la descripción.
- No se tocó la configuración de ajv de `apps/api` ni SPEC.md (no tiene una sección del cuerpo del alta que lo describa). REQ-SUC-001 ya estaba `hecho`.
- Pendiente sugerido (fuera del módulo): si se decide rechazar con 400, una tarea que cambie a la vez el esquema del módulo, la réplica del e2e de `apps/web` y su test de coerción.
- Verificación (máquina muy cargada): `pnpm verificar` pasó `lint` y cayó en `typecheck` por falta de memoria (exit 137 en `apps/web`, no un error de tipos). Se corrió el resto por separado: `tsc --noEmit` de `apps/web`, `apps/api`, `apps/worker`, `modulos/sucesos` y `modulos/red-ferroviaria` (los que no habían terminado) en 0; `pnpm limites` ok; `pnpm trazabilidad` ok; `pnpm test:cobertura` 4906/4907, con la única falla en el test de tiempo REQ-PLA-002 de `plataforma/db/src/plantilla.test.ts`, que corrido aparte pasa (6/6).
- Revisión: sin herramienta de subagentes en esta sesión, la revisión del diff la hizo el mismo agente contra la spec; sin hallazgos graves.
- Ajuste de la revisión de la PR #335 (2026-12-15): con `coerceTypes: "array"` ajv también desenvuelve el arreglo de un elemento, así que `[""]`, `[0]` y `[false]` en `conductor` o `jefeTren` valen `null` igual (`apps/web/src/onceDatosDePrueba.test.ts` los exige con 201). Se sumaron a `PERSONAS_VACIAS` (la `description` de las rutas del alta y la edición), al comentario de `persona` y a `VACIOS_QUE_VALEN_NULL` del test (constante nueva de esta tarea). Antes se confirmó que `onceDatosDePrueba.test.ts` compara solo el `body` del esquema con la réplica, no la `description` de la ruta, y se corrió en verde después del cambio: no hace falta tocar la réplica de `apps/web`.
