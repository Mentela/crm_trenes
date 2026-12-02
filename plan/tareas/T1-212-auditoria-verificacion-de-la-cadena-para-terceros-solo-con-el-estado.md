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

La revisión partía de una premisa falsa: que una autoridad o un tercero podía verificar la cadena con `comprobarRegistro`, «auditado y sin contenido». En `origin/desarrollo` (`plataforma/auditoria/src/comprobar.ts`), `comprobarRegistro` no llama a `auditar` y devuelve el `registro` completo (con `antes` y `despues`, incluidos el `motivo` y el `solicitante` de los pedidos de otras autoridades) en `coincide`, `huella-distinta` y `cadena-rota`; además dice si una huella candidata coincide, así que sirve de oráculo para confirmar por fuerza bruta un contenido previsible (SHA-256 sin sal). Es de uso interno (la verificación de las actas del ADR 0017, D) y no se expone a una autoridad; la PR #214 (integrada en `202c5ab`) ya corrigió el texto de `historial.ts` y `SPEC.md` que decía lo contrario.

Además, `historialDelModulo` (T1-187) no devuelve ninguna huella (ni `huella` ni `huellaAnterior`, de ningún registro; `plan/decisiones.md`, «Aceptadas por delegación», fila «El historial no devuelve ninguna huella»): esta verificación es la única vía para que un tercero acredite la integridad de la cadena, y no puede apoyarse en huellas que el historial haya entregado ni pedirlas como entrada.

## Criterio de aceptación

- `@crm/auditoria` exporta una verificación para terceros (el nombre lo fija la tarea; por ejemplo `verificarParaTerceros`) que devuelve **solo el estado**: si la cadena es íntegra hasta una secuencia o un anclaje dado, y si no, la secuencia del primer error y un motivo genérico, sin `antes`, `despues`, `actor`, `recurso`, `huella` ni `huellaAnterior` de ningún registro (Ley 25.326, art. 4 y 5; técnico 9.1.4 y 9.2.5). No recibe una huella candidata de un registro para compararla (no es un oráculo): compara contra los anclajes publicados (`anclarCabeza`) o recorre la cadena.
- **Rol exigido.** Solo la puede usar un usuario con el rol `cnrt` (`ROLES` de `plataforma/identidad/src/permisos.ts`: «CNRT (solo lectura)», `consultaAuditada: true`). Fuente: técnico 9.1.4 (el sistema se audita y sus registros quedan a disposición de la CNRT) y técnico 10.2 (la CNRT accede en solo lectura y con cada consulta auditada), los mismos que cita `permisos.ts`. Sin el rol, `ErrorDeDominio` 403 (`prohibido` de `@crm/nucleo`) antes de leer la cadena, y el rechazo también queda auditado. Hoy no hay otro rol de autoridad (BCyL, el Concedente o un juzgado no tienen rol en el realm `crm`): sumar uno es una decisión de `plataforma/identidad` (ADR 0004) que esta tarea no toma; si hace falta, ADR `Propuesta` y la tarea pasa a `bloqueada`.
- **La autoridad sale del usuario autenticado.** La función recibe el usuario que dejó el verificador de `plataforma/identidad` (`request.usuario`, tipo `Usuario`: `id`, `empresa` y `roles`; o un tipo estructural con esos campos si `@crm/auditoria` no debe depender de `@crm/identidad`, que hoy no está entre sus dependencias), y la autoridad que se audita es la de ese usuario (su rol y su `empresa`). Nunca la toma del cuerpo, de la consulta ni de un parámetro del pedido: no hay campo `autoridad` en la entrada. Test: un pedido que trae una `autoridad` en el cuerpo no cambia la que queda auditada (o se rechaza por propiedad no declarada).
- Queda auditada: cada llamada se registra con `auditar` en la misma transacción (quién, la autoridad del usuario autenticado, hasta qué secuencia y el resultado), como `auditarConsulta`.
- Tope de llamadas: un límite explícito por actor y por ventana de tiempo (constante en `LIMITES_DE_AUDITORIA` o junto a la función, con un comentario que cite el motivo), que se controla en la base (cuenta de las consultas auditadas de ese actor en la ventana) y, pasado el tope, lanza un `ErrorDeDominio` 429 (`plataforma/nucleo/src/errores.ts`) sin recorrer la cadena. Si el tope pide infraestructura de límite de frecuencia que hoy no existe (la planea T1-129 para sucesos), la tarea escribe un ADR `Propuesta` y pasa a `bloqueada`.
- `comprobarRegistro` sigue igual y queda documentado como interno en `SPEC.md` (no se expone a una autoridad ni a un tercero); la verificación para terceros es la que se documenta para ellos.
- Solo lectura con lo que `crm_app` ya tiene sobre `auditoria.registro`, más el `auditar` de la consulta; sin cambios en el registro.
- Tests con REQ-PLA-003 en el título: cadena íntegra y cadena alterada dan el estado sin ningún campo de registro (se comprueba el JSON completo de la respuesta); sin el rol `cnrt`, 403 sin recorrer la cadena; la autoridad auditada es la del usuario autenticado aunque el pedido traiga otra; la llamada queda auditada; pasado el tope, 429 sin recorrer la cadena; no hay parámetro para comparar una huella candidata. Ningún test existente se afloja.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #214 (T1-187), sesión del 2026-12-02: corrección de la premisa sobre `comprobarRegistro` y tarea nueva aceptada por delegación.
- REQ-PLA-003; técnico 9.1.4 y 9.2.5; contrato 7.2.9.1, 7.2.10.2 y 34.3; Ley 25.326, art. 4 y 5; ADR 0017 (D).
- Roles: `plataforma/identidad/src/permisos.ts` (`ROLES.cnrt`, comentario de técnico 10.2) y `plugin.ts` (`request.usuario`), verificado en `f24d31d`; técnico 9.1.4 en `docs/fuentes/sintesis_de_trabajo.md`.
- Verificado contra `origin/desarrollo` (`91b15b7`): `plataforma/auditoria/src/comprobar.ts` (`comprobarRegistro`, `ResultadoDeComprobacion`), `verificar.ts` (`verificarCadena`, `anclarCabeza`), `auditar.ts` y `limites.ts`. En `origin/tarea/T1-187` (`ba10156`): `src/historial.ts` (comentario que deja la verificación para terceros a otra tarea) y `SPEC.md`.

## Notas

- Creada por T1-209 (2026-12-02). Humana: `plataforma/auditoria` siempre lo es. Depende de T1-187 (humana, PR #214 abierta) porque el texto que documenta `comprobarRegistro` como interno y remite a esta tarea entra con ella.
- Ajustada por T1-219 (2026-12-02; `plan/decisiones.md`, «Aceptadas por delegación», filas «Rol y autoridad de la verificación para terceros» y «El historial no devuelve ninguna huella»): exige el rol `cnrt`, toma la autoridad del usuario autenticado y no supone que el historial entregue huellas. T1-187 ya está integrada (PR #214, `202c5ab`). Montar la ruta en la API (`apps/api` o el plugin del módulo que corresponda) es otra tarea: quien la monte pasa `request.usuario`, nunca el cuerpo.
- No se cruza con T1-200 (misma carpeta: `comprobarRegistro` sin contenido si no coincide y lote entero); si se toman a la vez, la segunda se rebasa sobre la primera.
