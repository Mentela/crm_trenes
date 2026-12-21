---
id: T1-326
titulo: Auditoría: leerAnclajes clasifica el tope de páginas de las anclas como manipulación y no como falla del almacén
etapa: 1
modulo: plataforma/auditoria
estado: hecha
depende: [T1-325]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Seguimiento de la PR #331 (T1-309, todavía sin integrar), que lo deja anotado en sus Notas («Seguimiento (otra tarea)»), y de su revisión independiente del 2026-12-15 (seguridad e integridad).

`leerAnclajes` (`plataforma/auditoria/src/anclajes.ts:151`) envuelve cualquier error de `fuente.listar` como `AnclajesNoDisponibles("almacen", …)` (`:159-160`). Con [T1-325](T1-325-archivos-pasar-el-tope-de-paginas-de-las-anclas-lanza-un-error-con-codigo-propio.md), el listado de anclas lanza un error con código propio al pasar el tope de páginas; mientras auditoría lo clasifique como `almacen`, la verificación para terceros (`src/terceros.ts`) deja como causa del 503 (en `cause` y en el log) una falla del almacén ante un prefijo `auditoria/anclas/` inundado de versiones, o un servidor que inventa marcadores, que es manipulación del bucket (ADR 0021, punto 1). La verificación para terceros tiene que distinguir una inundación del prefijo de una caída del almacén.

## Criterio de aceptación

- **Clasificación.** En el `catch` de `fuente.listar` (`anclajes.ts:159`), un error con el código de T1-325 (la marca `codigo = "anclas-excedidas"` de un `Error` común, reconocida por esa propiedad y no por `instanceof ErrorDeDominio` ni por la clase) se lanza como `AnclajesNoDisponibles("manipulacion", …)` con el error original en `cause`; todo otro error sigue como `almacen`. Sin sumar a `@crm/auditoria` una dependencia de `@crm/archivos`: el código queda documentado en el puerto `FuenteDeAnclajes` (`:67`) y en el comentario de `leerAnclajes` (`:138-150`, la lista de causas).
- **Test `REQ-PLA-003`** con una `FuenteDeAnclajes` falsa: un `listar` que lanza el error con ese código da `AnclajesNoDisponibles` con `causa: "manipulacion"`; uno que lanza un error cualquiera (o uno con otro `codigo`) sigue dando `causa: "almacen"`. Y uno en la verificación para terceros (`terceros.test.ts`): con esa fuente, la respuesta sigue siendo el mismo 503 `anclajes-no-disponibles` (ADR 0021, puntos 3 y 5: la causa no va al cliente; `anclajesNoDisponibles`, `terceros.ts:167`, lanzado en `:265`), y su `cause` es un `AnclajesNoDisponibles` con `causa: "manipulacion"`: es lo que queda en el log para quien opera y lo que distingue la inundación del prefijo de una caída del almacén.
- **Sin cambiar asserts de los tests existentes** de `anclajes.test.ts` y `terceros.test.ts`. Si alguno tuviera que cambiar, se dice por qué en Notas (es humana igual).
- `SPEC.md` de `plataforma/auditoria` suma el tope de páginas a lo que se clasifica como manipulación.
- `pnpm verificar` en verde.

## Fuentes

- PR #331 (T1-309), Notas de la tarea en `origin/tarea/T1-309` («Seguimiento (otra tarea)»: `leerAnclajes`, ~línea 160), y revisión independiente del 2026-12-15.
- ADR 0021, punto 1 y «Límites»; técnico 9.1.4, 9.2.5 y 10.2.
- Código leído en `origin/desarrollo` (`8eb284f`): `plataforma/auditoria/src/anclajes.ts` (`CausaDeAnclajesNoDisponibles`, `:81`; `AnclajesNoDisponibles`, `:89`) y `plataforma/auditoria/package.json`; en `origin/tarea/T1-309`, `plataforma/archivos/src/anclas.ts` y `src/s3.ts`.

## Notas

- Creada el 2026-12-15 por [T1-322](T1-322-plan-seguimientos-de-las-pr-326-a-335.md).
- **Humana:** `plataforma/auditoria` es zona marcada (la verificación para terceros responde a la CNRT, con efecto legal) y depende de T1-325, humana (ADR 0012 §1).
- Va aparte de T1-325 por la regla de un módulo por tarea.

### Plan y lo que se hizo (2026-12-21)

- Partí de `origin/desarrollo` con T1-325 (PR #368) integrada: `plataforma/archivos/src/anclas.ts` exporta `CODIGO_DE_ANCLAS_EXCEDIDAS = "anclas-excedidas"` y marca con él un `Error` común al pasar el tope de páginas.
- TDD: primero los tests (en rojo), después el código.
  - `anclajes.test.ts`, describe nuevo «leerAnclajes: el tope de páginas del listado es manipulación (T1-326)»: `listar` con la marca da `causa: "manipulacion"` con el original en `cause` y sin leer contenidos; una subclase de `Error` con la marca también (se reconoce por la propiedad, no por la clase); sin código, con otro código, con el código solo en el mensaje, en mayúsculas o no texto sigue `almacen`; un `leer` con la marca sigue `almacen` (el tope es del listado).
  - `terceros.test.ts`, describe nuevo «verificarParaTerceros: el tope de páginas de las anclas (T1-326)»: con esa fuente, el mismo 503 `anclajes-no-disponibles`, sin la causa en el mensaje ni en el cuerpo, sin registro, y su `cause` es `AnclajesNoDisponibles` con `causa: "manipulacion"` (y el original adentro); con el almacén caído, `cause` con `causa: "almacen"`.
- `anclajes.ts`: el `catch` de `fuente.listar` reconoce la marca con `esTopeDePaginasDeAnclas` (propiedad `codigo`, sin `instanceof`) y lanza `AnclajesNoDisponibles("manipulacion", …, { cause })`. La constante `CODIGO_DE_ANCLAS_EXCEDIDAS` se repite, sin exportar, en `anclajes.ts`: no se suma la dependencia de `@crm/archivos`. Documentado en el puerto `FuenteDeAnclajes` y en la lista de causas de `leerAnclajes`.
- `SPEC.md`: el tope de páginas entra en `manipulacion` (y sale de `almacen`).
- No se cambió ningún título ni assert de los tests existentes; solo se sumaron imports (`AnclajesNoDisponibles`, `FuenteDeAnclajes`, `leerAnclajes`) en `terceros.test.ts`.
- No hay patrón nuevo para `docs/arquitectura.md`. REQ-PLA-003 ya estaba `hecho`.
- Revisión: la herramienta de subagentes no está disponible en esta sesión; hice la revisión con el rol de `revisor-codigo` sobre el diff, sin hallazgos de correctitud. Queda para la revisión humana (zona marcada).
