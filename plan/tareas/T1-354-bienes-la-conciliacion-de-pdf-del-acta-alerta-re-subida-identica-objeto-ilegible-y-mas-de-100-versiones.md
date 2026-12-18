---
id: T1-354
titulo: Bienes: la conciliación de PDF del acta alerta una re-subida idéntica después de un borrado, un objeto que no se puede leer en plazo y una clave con más de 100 versiones
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-299]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Seguimientos de la revisión de la PR #385 (T1-299, sesión de revisión del 2026-12-18, sobre `77bb472`). La #385 se integró (`c429ddf`) antes del ajuste. El acta del inventario inicial y sus comunicaciones tienen efecto legal (ADR 0017; contrato 5.4.2 y 34.3): con estos tres huecos, una manipulación del acta puede pasar sin alerta. Todo en `modulos/bienes/src/aplicacion/conciliacionDePdfsDelActa.ts`.

## Criterio de aceptación

1. **Re-subida con los mismos bytes después de un borrado.** Con la huella recalculada igual a la de la intención (casos que hoy terminan `huerfana` o, con una fila que la nombra, `asentada`), mirar el historial de la clave con `versionesDe`: otras versiones o una marca de borrado además de la vigente son una manipulación (alerta y estado final). Si una fila nombra la clave, comparar también su versión (`archivo_version` o `constancia_version`) y su id con lo vigente y con la intención. Una intención ya `asentada` no la vuelve a mirar la conciliación: ese caso no es de esta tarea (ver Notas).
2. **Objeto que no se puede leer en plazo.** No bajar un objeto cuyo tamaño en HEAD pasa el tamaño máximo de archivo, y cortar la lectura al pasar el tamaño esperado (vale también para las ramas sin tamaño: `sin-huella` y la versión retenida debajo de una marca; HEAD sin ContentLength da 0, que no se toma como tamaño). Si el plazo de lectura vence, contar la corrida en la intención (columna nueva, migración nueva); desde 3 corridas seguidas, alerta (log `error`), no solo `warn`; la intención sigue como estaba. Un corte por la señal de la corrida (el worker se apaga) no cuenta.
3. **Clave con más de 100 versiones.** Alertar (no paginar: el tope de `versionesDe` es una decisión vigente de plataforma, T1-315/T1-316, y es otro módulo). Desde bienes el error solo se reconoce por su texto; un test contra el MinIO real lo ata a la redacción de plataforma.
- Cada punto con un test `REQ-BIE-006` que falla sin el arreglo. Si cambia el esquema, migración nueva (no se editan las existentes). `modulos/bienes/SPEC.md` describe el comportamiento nuevo. Ningún test existente se afloja. `pnpm verificar` pasa.

## Fuentes

- Revisión de la sesión de revisión sobre la PR #385 (`77bb472`), 2026-12-18.
- Código en `origin/desarrollo` (`c429ddf`): `modulos/bienes/src/aplicacion/conciliacionDePdfsDelActa.ts` (caso `esta`, línea 175; `versionesDe`, línea 178; plazo de lectura, línea 136; `warn` del error del almacén, línea 295).

## Notas

- Creada el 2026-12-18 por la sesión principal, a pedido de la sesión de revisión. Humana por el efecto legal. Va con su propia PR, no por un PR de plan.
- Quedan para la sección e (bajos de la misma revisión): el test no distingue la huella recalculada de la versión retenida de su metadato; ningún registro aísla su error (mismo patrón que T1-346); la migración 0014 no tiene test propio.
- 2026-12-18, implementación (ajuste de la revisión de la PR #386, que solo traía la spec). Criterios reescritos según los hallazgos de esa revisión (el 1 apuntaba a una rama que no se alcanza en un flujo real; el 2 no decía dónde contar ni qué pasaba con el apagado; el 3 pedía paginar en plataforma). En `conciliacionDePdfsDelActa.ts`:
  - **1**: con la huella igual a la de la intención, `versionesDe` de la clave. Otras entradas con una marca de borrado: `borrada-con-retencion` (`motivo: "re-subida-despues-de-un-borrado"`); sin marca: `huella-distinta` (`otras-versiones-en-la-clave`); con el historial en la auditoría y alerta. Una fila que nombra la clave con otra versión u otro id: `huella-distinta` (`no-es-la-version-registrada`). No se agregó un estado nuevo: los dos existentes son finales y con alerta.
  - **2**: el tamaño de HEAD que pasa `tamanoMaximoDeArchivo` (50 MiB por omisión, dependencia nueva opcional) da `huella-distinta` (`tamano-distinto`) sin bajar nada. **Desvío de la spec original** («si no coincide, sin bajarlo»): un objeto de otro tamaño que cabe se sigue bajando, porque el test de T1-299 («un objeto con el metadato sha256 de la intención y otro contenido…») exige su huella recalculada en la auditoría y en la alerta, y no se afloja. El costo queda acotado igual: la lectura se corta al pasar el tamaño esperado (`max(intención, HEAD)`), también en las ramas `sin-huella` y `borrada`. La lectura vencida (no la señal) suma `lecturas_vencidas` (migración `0015-lecturas-vencidas-de-los-pdf-del-acta.sql`: columna nueva; el trigger solo deja subirla de a una sin cambiar el estado, y una intención nace con 0); desde `LECTURAS_VENCIDAS_PARA_ALERTAR` = 3, alerta. El plazo se inyecta en los tests (`plazoDeLectura`).
  - **3**: el `Error` de `versionesDe` con más de 100 entradas se reconoce por su texto (`DEMASIADAS_VERSIONES`) y da alerta (`motivo: "demasiadas-versiones"`); la intención sigue como estaba. El test lo prueba contra el MinIO real con 100 versiones y una marca, así un cambio de redacción en plataforma lo rompe.
  - Tests nuevos `REQ-BIE-006` en `conciliacionDePdfsDelActa.test.ts` (describe T1-354), con un S3 de mentira local (`node:http`) para el contenido colgado o sin fin. Los 6 de comportamiento fallaron antes del arreglo (el de la base, por la columna). `SPEC.md` actualizado.
- Para otra tarea (no se abrió acá: un solo módulo y sin pisar ids en paralelo): (a) **plataforma/archivos**: que `versionesDe` lance un error con `codigo` al pasar las 100 entradas, para no depender del texto; (b) **bienes**: un acta o una comunicación ya `asentada` cuyo PDF se borra y se vuelve a subir no la vuelve a mirar ninguna corrida: la verificación del inventario (`leer` compara la huella, no la versión) tendría que comparar la versión vigente con `archivo_version` / `constancia_version` y mirar el historial de la clave.
