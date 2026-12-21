---
id: T1-325
titulo: Archivos: pasar el tope de páginas del listado de anclas lanza un error con código propio, distinguible de una falla del almacén
etapa: 1
modulo: plataforma/archivos
estado: hecha
depende: [T1-309]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Seguimiento de la PR #331 (T1-309, `origin/tarea/T1-309`, `0eefa2b`, todavía sin integrar), que lo deja anotado en sus Notas («Seguimiento (otra tarea)»), y de su revisión independiente del 2026-12-15 (seguridad e integridad).

T1-309 le puso tope de páginas al listado de anclas: `listar` (`plataforma/archivos/src/anclas.ts:261`, en `tarea/T1-309`) pasa `maximoDePaginasDeAnclas(versionesPorPagina)` (`MAXIMO_DE_PAGINAS_DE_ANCLAS`, `:57`) a `paginasDeVersiones` (`src/s3.ts:116`), que al llegar al tope con una página truncada lanza un `Error` genérico (`s3.ts:136-137`), y `errorDelBucket` (`anclas.ts:211`) lo deja pasar tal cual (`:282`). Quien llama no puede distinguirlo de una caída del almacén: un prefijo `auditoria/anclas/` inundado de versiones, o un servidor que inventa un marcador distinto en cada página, es una señal de manipulación del bucket, no de indisponibilidad. Lo necesita [T1-326](T1-326-auditoria-leeranclajes-clasifica-el-tope-de-paginas-de-las-anclas-como-manipulacion.md), que lo clasifica en `leerAnclajes`.

## Criterio de aceptación

- **Error distinguible y exportado.** Al pasar el tope de páginas, `listar` lanza un `Error` común (no un `ErrorDeDominio`) con una marca estable propia: la propiedad `codigo = "anclas-excedidas"` (o una clase propia que no herede de `ErrorDeDominio`), exportada como constante desde `plataforma/archivos/src/anclas.ts` (sale por `src/index.ts`, que reexporta `anclas.ts`) junto con una función que lo reconozca por esa marca. No es `ErrorDeDominio` a propósito: un `ErrorDeDominio` llega a la respuesta HTTP y el mensaje nombra el bucket; los errores del bucket son `Error` común para que no salgan al cliente (`plataforma/nucleo/src/errores.ts:1-3`), y el test existente lo afirma (`src/anclas.test.ts:445`, `not.toBeInstanceOf(ErrorDeDominio)`). El mensaje sigue nombrando el bucket y el tope (`/tope de \d+ páginas/`, como lo afirma hoy `src/anclas.test.ts:446`). Los otros cortes del listado (marcador repetido, página cortada sin marcador, versión sin clave) siguen como están: esta tarea no los reclasifica.
- **Solo el listado de anclas.** `paginasDeVersiones` es compartida con `versionesDe` del almacén común (`src/almacen.ts:334`), que no lleva este tope ([T1-315](T1-315-archivos-versionesde-mide-la-lectura-de-retenciones-y-la-acota.md) le pone el suyo, de versiones por clave). El código nuevo no cambia lo que lanza `versionesDe`: la tarea elige si `paginasDeVersiones` lanza un error tipado que `listar` traduce, o si `listar` lo traduce por su cuenta, y lo dice en Notas.
- **Fail-closed sin cambios.** Pasar el tope sigue lanzando sin pedir la página siguiente y sin devolver un listado parcial; el borde «exactamente el tope con la última página sin truncar» de T1-309 sigue terminando bien.
- **Test `REQ-PLA-003`** en `src/anclas.test.ts`, con el cliente falso de T1-309 que inventa un marcador nuevo en cada página: el error de `listar` al pasar el tope trae el código exportado (con las páginas de S3 y con `versionesPorPagina` chico), y un error de S3 cualquiera (por ejemplo un 503) no lo trae.
- **Sin cambiar asserts de los tests existentes.** El test de `:426` («se corta con error al llegar al tope de páginas…») sigue pasando tal cual, incluido su `not.toBeInstanceOf(ErrorDeDominio)` de `:445`.
- `SPEC.md` de `plataforma/archivos` dice qué lanza `listar` al pasar el tope y con qué código.
- `pnpm verificar` en verde.

## Fuentes

- PR #331 (T1-309), Notas de la tarea en `origin/tarea/T1-309` («Seguimiento (otra tarea)»), y revisión independiente del 2026-12-15.
- ADR 0021, punto 1 (anclajes publicados por versiones); técnico 9.1.4, 9.2.5 y 10.2.
- Código leído en `origin/tarea/T1-309` (`0eefa2b`): `plataforma/archivos/src/s3.ts`, `src/anclas.ts`, `src/anclas.test.ts`, `src/almacen.ts` y `src/index.ts`; `plataforma/archivos/package.json` (depende de `@crm/nucleo`).

## Notas

- Creada el 2026-12-15 por [T1-322](T1-322-plan-seguimientos-de-las-pr-326-a-335.md).
- **Humana:** `plataforma/archivos` es zona marcada (como [T1-309](T1-309-archivos-cota-de-paginas-de-las-anclas-nosuchbucket-al-publicar-y-senal-por-llamada-en-subir.md) y T1-315) y depende de T1-309, humana (ninguna automática depende de una humana, ADR 0012 §1). Las citas son de `tarea/T1-309`: se toma cuando la #331 esté integrada.
- Toca `src/s3.ts` y `src/anclas.ts`, igual que T1-315 (`versionesDe` usa `paginasDeVersiones`): conviene tomarlas en serie.
- El código lo lee `plataforma/auditoria` sin depender de `@crm/archivos` (`@crm/auditoria` depende solo de `@crm/db` y `@crm/nucleo`; `FuenteDeAnclajes` es un puerto suyo): por eso una marca estable en el error (`codigo = "anclas-excedidas"`), que auditoría reconoce por la marca sin importar la clase ni `instanceof`, y no un `ErrorDeDominio` (llegaría al cliente con el nombre del bucket). Decidido el 2026-12-15 por la sesión de revisión, por delegación de Lorenzo, en la revisión de la PR #338.
- **Hecho (2026-12-17):**
  - Plan: test rojo primero en `src/anclas.test.ts` (código exportado con las páginas de S3 y con `versionesPorPagina` chico, 503 sin código, los otros cortes sin código, reconocedor), después el código mínimo, después la SPEC.
  - Decisión pedida por el criterio «Solo el listado de anclas»: `paginasDeVersiones` (`src/s3.ts`) lanza un error tipado interno, `TopeDePaginasExcedido` (no sale por `src/index.ts`), y `listar` lo traduce en `errorDelBucket` a un `Error` común con `codigo = "anclas-excedidas"` que nombra el bucket y el tope, con el interno en `cause`. `versionesDe` no pasa `maximoDePaginas`, así que lo que lanza no cambia (su tope de T1-315 es otro, por clave).
  - Exportados desde `src/anclas.ts`: `CODIGO_DE_ANCLAS_EXCEDIDAS`, el tipo `ErrorDeAnclasExcedidas` y `esErrorDeAnclasExcedidas(error)` (reconoce un `Error` con la marca; un `ErrorDeDominio` nunca lo es).
  - Los asserts de los tests existentes no cambiaron; los otros cortes del listado siguen sin código. `SPEC.md` dice qué lanza `listar` al pasar el tope.
  - REQ-PLA-003 ya estaba `Estado: hecho`: no se tocó `plan/requisitos/`.
  - Revisión: en esta sesión no había herramienta de subagentes; la revisión de `revisor-codigo` se hizo en el mismo contexto leyendo el rol. Único cambio que salió: el campo del error interno pasó de `Bucket` a `bucket` (identificadores en minúscula). Sin problemas de correctitud.
  - Verificación: `pnpm verificar` en verde (ver la PR).
