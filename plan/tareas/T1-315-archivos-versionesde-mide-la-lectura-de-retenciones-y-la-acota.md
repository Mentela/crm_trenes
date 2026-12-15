---
id: T1-315
titulo: Archivos: versionesDe mide la lectura de retenciones una por versión, la acota con un tope de versiones y, si la medición lo pide, la hace con concurrencia acotada que respeta la señal
etapa: 1
modulo: plataforma/archivos
estado: lista
depende: [T1-298]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión independiente de la PR #321 (T1-298, `origin/tarea/T1-298`, `7561256`), 2026-12-15, nit. `versionesDe` de `crearAlmacen` (`plataforma/archivos/src/almacen.ts`) lista las versiones de una clave y después llama a `GetObjectRetention` (`retencionDe`) **una vez por versión, en serie** («Una por una, en el orden del listado: son pocas por clave»): N+1 pedidos sin concurrencia y sin tope de versiones. Con una clave normal (una versión, a lo sumo una marca encima) no importa; con una clave con muchas versiones (justo el caso de una manipulación que la conciliación del acta de [T1-299](T1-299-bienes-la-conciliacion-de-pdf-del-acta-distingue-borrado-huella-distinta-y-subida-tardia.md) quiere ver) la lectura crece sin cota y se come el plazo que pasa quien concilia.

Se abre como tarea porque lo consume una conciliación con efecto legal (ADR 0017; contrato 5.4.2 y 34.3) que corre con plazo. **Primero se mide; la concurrencia se cambia solo si pasa el umbral.** El ítem de la revisión solo fija «medir antes de cambiar; si hace falta, concurrencia acotada (p. ej. 4)» y nota que no hay tope: el umbral de 250 ms, el tope de 100 versiones y que el tope lance error en vez de truncar los propuso T1-312 y están **confirmados por delegación, 2026-12-15** (sesión de revisión, por delegación de Lorenzo), como valores iniciales (ver Notas).

## Criterio de aceptación

- **Medir primero.** Contra el MinIO de los tests (`src/pruebas.ts`), se mide `versionesDe` sobre una clave con 1, 10 y 50 versiones (5 corridas cada una, mediana) y se anotan los números en las Notas de la tarea y en `SPEC.md`. No es un test (un test de tiempo falla bajo carga compartida). **Umbral (confirmado por delegación, 2026-12-15):** si la mediana con 10 versiones supera **250 ms** (constante con nombre y comentario que diga de dónde sale), se aplica la concurrencia acotada de abajo; si no, la lectura queda en serie y `SPEC.md` dice por qué (con la medición), y la PR lo explica con la medición.
- **Tope de versiones (siempre; valor y comportamiento confirmados por delegación, 2026-12-15).** `versionesDe` deja de listar al pasar un tope con nombre (`MAXIMO_DE_VERSIONES_POR_CLAVE = 100`, con un comentario que diga de dónde sale: `subir` escribe una sola vez por clave) y lanza un `Error` sin código que nombra la clave y el tope, **antes** de leer ninguna retención. **Las marcas de borrado cuentan para el tope** (ajustada por T1-316, ítem g, por delegación, 2026-12-15): cada marca es una entrada más de `ListObjectVersions` y alarga el listado y su paginación, así que el tope se aplica a las entradas de la clave (versiones más marcas), no solo a las versiones con contenido. Nunca devuelve una lista truncada: quien concilia lo trata como falla del almacén, no como una clave con menos versiones. Tests con `REQ-BIE-006` en el título, con un cliente falso que lista las entradas que el test le da (o con el tope bajado por opción, como `versionesPorPagina`): con más versiones que el tope rechaza sin mandar ningún `GetObjectRetentionCommand`; con **100 versiones y 1 marca de borrado** (101 entradas) lanza igual, sin mandar ningún `GetObjectRetentionCommand`; con 99 versiones y 1 marca (100 entradas) no lanza.
- **Concurrencia acotada (solo si pasa el umbral).** Las retenciones se leen con a lo sumo **4** pedidos en vuelo (el valor del ítem de la revisión) (constante con nombre), el resultado sale en el orden del listado (el mismo que hoy) y la señal se respeta: con `signal` abortado no se lanza ningún pedido más, los que están en vuelo se cortan por su `abortSignal` y `versionesDe` rechaza con el aborto; la primera falla que no es `sin-retencion` ni `sin-permiso` corta los pedidos que faltan y se propaga. Tests con `REQ-BIE-006` en el título, con un cliente falso que cuenta los `GetObjectRetentionCommand` en vuelo y responde cuando el test lo libera: con 10 versiones nunca hay más de 4 en vuelo y la lista sale en el orden del listado; abortar con 4 en vuelo deja exactamente esos 4 pedidos mandados y rechaza; una falla en la segunda versión no lanza las que faltan después de la ventana en vuelo.
- `plataforma/archivos/SPEC.md` («Versiones de una clave del almacén común») suma el tope, la medición y, si aplica, la concurrencia. Ningún test existente de `versionesDe` cambia de título ni de asserts. Nada cambia fuera de `plataforma/archivos`. `pnpm verificar` pasa.

## Fuentes

- Revisión independiente de las PR #319, #320 y #321 (2026-12-15), ítem p (nit de la #321).
- [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md); ADR 0002 (COMPLIANCE); contrato 5.4.2 y 34.3; REQ-BIE-006.
- `origin/tarea/T1-298` (`7561256`): `plataforma/archivos/src/almacen.ts` (`versionesDe`, `retencionDe`, `OpcionesDelAlmacen.versionesPorPagina`), `src/s3.ts` (`paginasDeVersiones`), `src/almacen.test.ts` (`describe("versionesDe")`, por ejemplo «REQ-BIE-006: pagina hasta el final y no pierde versiones ni marcas») y `SPEC.md`.

## Notas

- Creada el 2026-12-15 por [T1-312](T1-312-plan-seguimientos-de-las-pr-319-a-321.md).
- **Confirmado por delegación, 2026-12-15:** el umbral (250 ms de mediana con 10 versiones), el valor del tope (100) y que pasarlo lance error en vez de truncar no vienen de la revisión, los propuso T1-312; la sesión de revisión los confirmó por delegación de Lorenzo como valores iniciales (`plan/decisiones.md`, «Aceptadas por delegación», y sección a de `plan/handoff-cierre.md`). La tarea los deja como constantes con nombre y comentario, y la medición va en la PR. Si la medición muestra que no sirven, la PR lo dice y se ajustan con una fila nueva.
- **Humana:** `plataforma/archivos` es zona marcada, la consume una conciliación con efecto legal y depende de T1-298, humana. Depende de T1-298 porque cambia `versionesDe`, que entra con la #321.
- Si [T1-309](T1-309-archivos-cota-de-paginas-de-las-anclas-nosuchbucket-al-publicar-y-senal-por-llamada-en-subir.md) ya puso la cota de páginas en `paginasDeVersiones` (donde la #321 movió la paginación de las anclas), el tope de versiones de esta tarea se suma a esa cota, no la reemplaza.
- **Ajustada por T1-316** ([T1-316](T1-316-plan-seguimientos-de-las-pr-319-a-323.md), 2026-12-15): el criterio «Tope de versiones» dice que las marcas de borrado cuentan para el tope de 100 y suma el test de 100 versiones y 1 marca, que lanza (ítem g de la sesión de revisión sobre la #322, por delegación de Lorenzo). Hoy `versionesDe` no llama a `GetObjectRetention` por una marca (`plataforma/archivos/src/almacen.ts`, la rama `if (marcaDeBorrado)`): la marca cuesta en el listado, no en las retenciones. Las filas de `plan/decisiones.md` y de la sección a de `plan/handoff-cierre.md` se ajustaron igual. Sin cambio de id, estado ni dependencias.
