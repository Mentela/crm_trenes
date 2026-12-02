---
id: T1-197
titulo: Identidad: el verificador rechaza el rol concesionario combinado con subcontratista u operador
etapa: 1
modulo: plataforma/identidad
estado: hecha
depende: [T1-75]
requisitos: [REQ-PLA-006]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #199 (T1-75), aplicado por delegación de Lorenzo (sesión de revisión, 2026-12-01; `plan/decisiones.md`, «Aceptadas por delegación»): un usuario con roles combinados, `concesionario` más `subcontratista` u `operador`, pasa los controles que exigen el rol concesionario de la empresa del suceso.

Hoy en `origin/desarrollo` (`7b73e71`):

- `plataforma/identidad/src/permisos.ts` (línea 65) define `ROLES_VEDADOS_A_RESERVADOS = ["subcontratista", "operador", "cnrt"]`, y `rolesReservadosValidos` (`verificador.ts`, línea 106) lo usa solo cuando el token trae un rol reservado (`administracion`, `datos_reservados`). Sin rol reservado, el verificador acepta cualquier combinación de `concesionario`, `subcontratista` y `operador`.
- `exigirConcesionarioDelSuceso` (`modulos/sucesos/src/aplicacion/exportacion.ts`, línea 377; integrada con T1-75 en `bb97b5c`) y `validarDifusion` (`modulos/sucesos/src/aplicacion/avisos.ts`, línea 388) piden `tieneRol(usuario, "concesionario")` y la empresa del suceso: un token con `concesionario` y `operador` los pasa, aunque el contrato 7.2.10.2 separa al concesionario del operador vinculado.

Por qué no un código nuevo (revisión de la PR #210, 2026-12-02): la web trata un 403 con otro código como rechazo definitivo del pedido. La cola sin conexión (`crearColaSinConexion`, `plataforma/ui/src/sinConexion/cola.ts`, líneas 284 a 291; la usa `apps/web/src/pwa/cola.ts`) solo retiene lo capturado ante `esRolReservadoNoHabilitado` (`plataforma/ui/src/http.ts`, líneas 42 a 50, que compara con `CODIGO_ROL_RESERVADO_NO_HABILITADO`, línea 22) y marca `rechazado` cualquier otro 403; el cliente HTTP (`crearClienteHttp`, mismo archivo) solo llama a `alRolNoHabilitado` con ese código, y sin eso la web no muestra el aviso de asignación de roles (`apps/web/src/sesion/cliente.ts`, línea 25; `rolNoHabilitado.ts`; `AvisoDeRolNoHabilitado.tsx`). El contrato está en `plataforma/ui/SPEC.md` («Contrato del 403 de rol reservado no habilitado», fila «Cola sin conexión»: «Un 403 con otro código es un rechazo definitivo») y en `plataforma/identidad/SPEC.md` (línea 20). Con un código propio, lo que un usuario con roles combinados capturó en campo quedaría rechazado para siempre.

## Criterio de aceptación

- Contrato 7.2.10.2: el verificador rechaza entero, con el 403 `rol-reservado-no-habilitado` que ya existe (`rolReservadoNoHabilitado()`, `CODIGO_ROL_RESERVADO_NO_HABILITADO` en `plataforma/identidad/src/verificador.ts`, línea 32; T1-112), un token que combina `concesionario` con `subcontratista` u `operador`. No se crea un código nuevo: así la cola sin conexión retiene lo capturado (`detenido: "rol-reservado-no-habilitado"`) y la web muestra el aviso de asignación de roles sin cambios en `@crm/ui` ni en `apps/web`. Se rechaza después de verificar firma, emisor, audiencia, `typ` y claims (un token inválido sigue dando 401, nunca 403).
- La regla vive en `plataforma/identidad` (una lista de roles incompatibles con `concesionario`, exportada y comentada con su artículo, junto a `ROLES_VEDADOS_A_RESERVADOS`); `exigirConcesionarioDelSuceso` y `validarDifusion` quedan cubiertos sin tocar `modulos/sucesos`. El comentario de `rolReservadoNoHabilitado` y la fila del 403 de `plataforma/identidad/SPEC.md` (línea 20) dicen que el código también cubre los roles combinados del concesionario.
- Tests con REQ-PLA-006 en el título: `concesionario` + `operador` y `concesionario` + `subcontratista` dan 403 `rol-reservado-no-habilitado`; `concesionario` solo, `subcontratista` solo y `operador` solo siguen pasando; un token mal firmado con la combinación da 401. Los tests de la web del 403 (`apps/web/src/sesion/rolNoHabilitado.test.tsx`, `unaSolaAlerta.test.tsx` y `apps/web/e2e/rol-no-habilitado.spec.ts`, T1-109 y T1-138) no cambian: el código es el mismo.
- Ningún test existente se afloja.

## Fuentes

- Revisión de la PR #199 (T1-75), seguimiento del 2026-12-01; regla de delegación de Lorenzo (`plan/decisiones.md`, fila «Roles combinados del concesionario»).
- Revisión de la PR #210 (T1-196), 2026-12-02, punto 1 (medio): reusar `rol-reservado-no-habilitado` en vez de un código propio (`plan/decisiones.md`, fila «Código del 403 de los roles combinados del concesionario»).
- Contrato 7.2.10.2 (separación frente al operador vinculado); REQ-PLA-006; T1-112 (403 `rol-reservado-no-habilitado`); T1-113, T1-109 y T1-138 (el 403 del lado de la web).
- Código en `origin/desarrollo` (`7b73e71`): `plataforma/identidad/src/permisos.ts`, `verificador.ts` y `SPEC.md`; `modulos/sucesos/src/aplicacion/exportacion.ts` y `avisos.ts`; `plataforma/ui/src/http.ts`, `src/sinConexion/cola.ts` y `SPEC.md`; `apps/web/src/pwa/cola.ts` y `apps/web/src/sesion/`.

## Notas

- Creada por T1-196 (2026-12-01). Humana: `plataforma/identidad` siempre lo es. T1-75 ya está integrada (`bb97b5c`).
- Ajustada por T1-202 (2026-12-02): el criterio pasa de un código propio a reusar `rol-reservado-no-habilitado`. La fila «Cuándo» del contrato en `plataforma/ui/SPEC.md` habla de «un rol reservado que no corresponde»; si hace falta nombrar ahí la combinación del concesionario, es otra tarea (`plataforma/ui`), no bloquea esta: el comportamiento de la web no cambia.
- Alternativa que queda escrita en `plan/decisiones.md`: una política explícita (por ejemplo, que con roles combinados prevalezca el más restrictivo). Si al implementarla aparece que Keycloak asigna estas combinaciones a propósito (por ejemplo, un empleado del concesionario que también opera), se escribe un ADR `Propuesta` y la tarea pasa a `bloqueada`.
- `concesionario` con `cnrt`: la CNRT es solo lectura (`soloLectura`), pero `exigirConcesionarioDelSuceso` solo mira `concesionario`. La tarea comprueba si esa combinación también pasa el expediente para la autoridad y, si pasa, la suma a la lista con su test (técnico 10.2).
- Hecha (2026-12-02). Plan: tests primero (rojos), regla en `permisos.ts`, chequeo en el verificador, SPEC. Qué se hizo:
  - `plataforma/identidad/src/permisos.ts`: `ROLES_INCOMPATIBLES_CON_CONCESIONARIO` (`subcontratista`, `operador`, `cnrt`; contrato 7.2.10.2 y técnico 10.2) junto a `ROLES_VEDADOS_A_RESERVADOS`, y `rolesDelConcesionarioValidos(usuario)`.
  - `plataforma/identidad/src/verificador.ts`: después de firma, emisor, audiencia, `typ`, claims y del chequeo de roles reservados, un token con `concesionario` y un rol incompatible se rechaza con `rolReservadoNoHabilitado()` (mismo código `rol-reservado-no-habilitado`; ahora acepta un `detalle` opcional para decir que es la combinación del concesionario). El comentario dice que el código cubre también este caso. No depende de `empresaConcesionaria`: se rechaza con o sin ella.
  - `concesionario` + `cnrt`: comprobado que pasaba el expediente para la autoridad (`exportarExpedienteParaAutoridad` solo lee y `exigirConcesionarioDelSuceso` solo mira `concesionario`; el `soloLectura` de la CNRT no frena una lectura), así que se suma a la lista con su test.
  - El realm de desarrollo (`keycloak/realm-crm.json`) no asigna ninguna de estas combinaciones: no hizo falta ADR.
  - `SPEC.md`: la fila del 403 y la fila «Cuándo» del contrato nombran la combinación del concesionario.
  - Tests (REQ-PLA-006): `src/verificador.test.ts` (concesionario + operador, + subcontratista y + cnrt dan 403 con y sin empresa del concesionario; los tokens inválidos o vencidos con la combinación siguen en 401; cada rol solo sigue pasando) y `src/plugin.test.ts` (respuesta HTTP 403 problem+json sin `WWW-Authenticate`). Los tests de la web del 403 no cambiaron.
  - Sin tocar `modulos/sucesos` ni `@crm/ui`/`apps/web`. El test de `modulos/trafico/src/http/decisiones.test.ts` con usuarios mixtos sigue en 403 (ahora lo da el verificador).
  - Revisión: en esta sesión no había herramienta de subagentes; la revisión de código y seguridad se hizo leyendo los roles de `agents/revisor-codigo.md` y `revisor-seguridad.md` sobre el diff, sin hallazgos críticos ni altos.
