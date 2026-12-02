---
id: T1-197
titulo: Identidad: el verificador rechaza el rol concesionario combinado con subcontratista u operador
etapa: 1
modulo: plataforma/identidad
estado: lista
depende: [T1-75]
requisitos: [REQ-PLA-006]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #199 (T1-75), aplicado por delegación de Lorenzo (sesión de revisión, 2026-12-01; `plan/decisiones.md`, «Aceptadas por delegación»): un usuario con roles combinados, `concesionario` más `subcontratista` u `operador`, pasa los controles que exigen el rol concesionario de la empresa del suceso.

Hoy en `origin/desarrollo` (`bb97b5c`):

- `plataforma/identidad/src/permisos.ts` define `ROLES_VEDADOS_A_RESERVADOS = ["subcontratista", "operador", "cnrt"]`, y `rolesReservadosValidos` (`verificador.ts`) lo usa solo cuando el token trae un rol reservado (`administracion`, `datos_reservados`). Sin rol reservado, el verificador acepta cualquier combinación de `concesionario`, `subcontratista` y `operador`.
- `exigirConcesionarioDelSuceso` (`modulos/sucesos/src/aplicacion/exportacion.ts`; llega con la PR #199 y no existe en `origin/desarrollo` hasta que se integre) y `validarDifusion` (`modulos/sucesos/src/aplicacion/avisos.ts`) piden `tieneRol(usuario, "concesionario")` y la empresa del suceso: un token con `concesionario` y `operador` los pasa, aunque el contrato 7.2.10.2 separa al concesionario del operador vinculado.

## Criterio de aceptación

- Contrato 7.2.10.2: el verificador rechaza entero, con un `ErrorDeDominio` 403 de código propio (como `rol-reservado-no-habilitado`, T1-112), un token que combina `concesionario` con `subcontratista` u `operador`. Se rechaza después de verificar firma, emisor, audiencia, `typ` y claims (un token inválido sigue dando 401, nunca 403).
- La regla vive en `plataforma/identidad` (una lista de roles incompatibles con `concesionario`, exportada y comentada con su artículo); `exigirConcesionarioDelSuceso` y `validarDifusion` quedan cubiertos sin tocar `modulos/sucesos`.
- Tests con REQ-PLA-006 en el título: `concesionario` + `operador` y `concesionario` + `subcontratista` dan 403 con el código nuevo; `concesionario` solo, `subcontratista` solo y `operador` solo siguen pasando; un token mal firmado con la combinación da 401. El test espejo de la web (`plataforma/ui/src/sesion`, REQ-PLA-006) se revisa: si muestra el error del verificador por código, se suma el código nuevo en la misma PR (como T1-86, `plan/decisiones.md`).
- Ningún test existente se afloja.

## Fuentes

- Revisión de la PR #199 (T1-75), seguimiento del 2026-12-01; regla de delegación de Lorenzo (`plan/decisiones.md`, fila «Roles combinados del concesionario»).
- Contrato 7.2.10.2 (separación frente al operador vinculado); REQ-PLA-006; T1-112 (403 `rol-reservado-no-habilitado`).
- Código en `origin/desarrollo` (`bb97b5c`): `plataforma/identidad/src/permisos.ts` y `verificador.ts`; `modulos/sucesos/src/aplicacion/exportacion.ts` y `avisos.ts`.

## Notas

- Creada por T1-196 (2026-12-01). Humana: `plataforma/identidad` siempre lo es. T1-75 ya está integrada (`bb97b5c`).
- Alternativa que queda escrita en `plan/decisiones.md`: una política explícita (por ejemplo, que con roles combinados prevalezca el más restrictivo). Si al implementarla aparece que Keycloak asigna estas combinaciones a propósito (por ejemplo, un empleado del concesionario que también opera), se escribe un ADR `Propuesta` y la tarea pasa a `bloqueada`.
- `concesionario` con `cnrt`: la CNRT es solo lectura (`soloLectura`), pero `exigirConcesionarioDelSuceso` solo mira `concesionario`. La tarea comprueba si esa combinación también pasa el expediente para la autoridad y, si pasa, la suma a la lista con su test (técnico 10.2).
