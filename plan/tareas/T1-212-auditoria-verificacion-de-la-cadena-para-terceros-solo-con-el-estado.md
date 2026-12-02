---
id: T1-212
titulo: Auditoría: verificación de la cadena para terceros, solo con el estado, auditada y con tope de llamadas
etapa: 1
modulo: plataforma/auditoria
estado: lista
depende: [T1-182, T1-187]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #214 (T1-187), sesión del 2026-12-02, aplicado por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «`comprobarRegistro` no es una verificación para terceros»).

La revisión partía de una premisa falsa: que una autoridad o un tercero podía verificar la cadena con `comprobarRegistro`, «auditado y sin contenido». En `origin/desarrollo` (`plataforma/auditoria/src/comprobar.ts`), `comprobarRegistro` no llama a `auditar` y devuelve el `registro` completo (con `antes` y `despues`, incluidos el `motivo` y el `solicitante` de los pedidos de otras autoridades) en `coincide`, `huella-distinta` y `cadena-rota`; además dice si una huella candidata coincide, así que sirve de oráculo para confirmar por fuerza bruta un contenido previsible (SHA-256 sin sal). Es de uso interno (la verificación de las actas del ADR 0017, D) y no se expone a una autoridad; la rama de la PR #214 ya corrige el texto de `historial.ts` y `SPEC.md` que decía lo contrario (`ba10156`).

## Criterio de aceptación

- `@crm/auditoria` exporta una verificación para terceros (el nombre lo fija la tarea; por ejemplo `verificarParaTerceros`) que devuelve **solo el estado**: si la cadena es íntegra hasta una secuencia o un anclaje dado, y si no, la secuencia del primer error y un motivo genérico, sin `antes`, `despues`, `actor`, `recurso`, `huella` ni `huellaAnterior` de ningún registro (Ley 25.326, art. 4 y 5; técnico 9.1.4 y 9.2.5). No recibe una huella candidata de un registro para compararla (no es un oráculo): compara contra los anclajes publicados (`anclarCabeza`) o recorre la cadena.
- Queda auditada: cada llamada se registra con `auditar` en la misma transacción (quién, para qué autoridad, hasta qué secuencia y el resultado), como `auditarConsulta`.
- Tope de llamadas: un límite explícito por actor y por ventana de tiempo (constante en `LIMITES_DE_AUDITORIA` o junto a la función, con un comentario que cite el motivo), que se controla en la base (cuenta de las consultas auditadas de ese actor en la ventana) y, pasado el tope, lanza un `ErrorDeDominio` 429 (`plataforma/nucleo/src/errores.ts`) sin recorrer la cadena. Si el tope pide infraestructura de límite de frecuencia que hoy no existe (la planea T1-129 para sucesos), la tarea escribe un ADR `Propuesta` y pasa a `bloqueada`.
- `comprobarRegistro` sigue igual y queda documentado como interno en `SPEC.md` (no se expone a una autoridad ni a un tercero); la verificación para terceros es la que se documenta para ellos.
- Solo lectura con lo que `crm_app` ya tiene sobre `auditoria.registro`, más el `auditar` de la consulta; sin cambios en el registro.
- Tests con REQ-PLA-003 en el título: cadena íntegra y cadena alterada dan el estado sin ningún campo de registro (se comprueba el JSON completo de la respuesta); la llamada queda auditada; pasado el tope, 429 sin recorrer la cadena; no hay parámetro para comparar una huella candidata. Ningún test existente se afloja.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #214 (T1-187), sesión del 2026-12-02: corrección de la premisa sobre `comprobarRegistro` y tarea nueva aceptada por delegación.
- REQ-PLA-003; técnico 9.1.4 y 9.2.5; contrato 7.2.9.1, 7.2.10.2 y 34.3; Ley 25.326, art. 4 y 5; ADR 0017 (D).
- Verificado contra `origin/desarrollo` (`91b15b7`): `plataforma/auditoria/src/comprobar.ts` (`comprobarRegistro`, `ResultadoDeComprobacion`), `verificar.ts` (`verificarCadena`, `anclarCabeza`), `auditar.ts` y `limites.ts`. En `origin/tarea/T1-187` (`ba10156`): `src/historial.ts` (comentario que deja la verificación para terceros a otra tarea) y `SPEC.md`.

## Notas

- Creada por T1-209 (2026-12-02). Humana: `plataforma/auditoria` siempre lo es. Depende de T1-187 (humana, PR #214 abierta) porque el texto que documenta `comprobarRegistro` como interno y remite a esta tarea entra con ella.
- No se cruza con T1-200 (misma carpeta: `comprobarRegistro` sin contenido si no coincide y lote entero); si se toman a la vez, la segunda se rebasa sobre la primera.
