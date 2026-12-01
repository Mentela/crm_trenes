---
id: T1-178
titulo: Sucesos: conductor y jefe de tren vacíos, 0 o false con un comportamiento explícito y testeado
etapa: 1
modulo: modulos/sucesos
estado: lista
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
