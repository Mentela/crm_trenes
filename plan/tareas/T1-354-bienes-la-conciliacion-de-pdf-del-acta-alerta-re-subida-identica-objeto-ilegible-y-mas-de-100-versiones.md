---
id: T1-354
titulo: Bienes: la conciliación de PDF del acta alerta una re-subida idéntica después de un borrado, un objeto que no se puede leer en plazo y una clave con más de 100 versiones
etapa: 1
modulo: modulos/bienes
estado: en_curso
depende: [T1-299]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Seguimientos de la revisión de la PR #385 (T1-299, sesión de revisión del 2026-12-18, sobre `77bb472`). La #385 se integró (`c429ddf`) antes del ajuste. El acta del inventario inicial y sus comunicaciones tienen efecto legal (ADR 0017; contrato 5.4.2 y 34.3): con estos tres huecos, una manipulación del acta puede pasar sin alerta. Todo en `modulos/bienes/src/aplicacion/conciliacionDePdfsDelActa.ts`.

## Criterio de aceptación

1. **Re-subida con los mismos bytes después de un borrado.** En el caso `esta` (objeto vigente con metadato) la conciliación no consulta `versionesDe` ni compara la versión que registró el acta: si alguien borró el PDF y lo volvió a subir idéntico, queda `asentada` sin alerta. Comparar la versión vigente con la registrada; si no coincide (o hubo una marca de borrado en el medio), alerta de manipulación.
2. **Objeto que no se puede leer en plazo.** Si el objeto es muy grande, vence la lectura de 2 min y la intención queda pendiente para siempre, con solo un `warn`. Comparar el tamaño con el esperado antes de bajar el contenido: si no coincide, `huella-distinta` sin bajarlo. Si el plazo de lectura vence en varias corridas seguidas, alerta (no solo `warn`).
3. **Clave con más de 100 versiones.** `versionesDe` lanza un error genérico que esconde la marca de borrado. Paginar (preferido) o, si no se puede, alertar.
- Cada punto con un test `REQ-BIE-006` que falla sin el arreglo. Si cambia el esquema, migración nueva (no se editan las existentes). `modulos/bienes/SPEC.md` describe el comportamiento nuevo. Ningún test existente se afloja. `pnpm verificar` pasa.

## Fuentes

- Revisión de la sesión de revisión sobre la PR #385 (`77bb472`), 2026-12-18.
- Código en `origin/desarrollo` (`c429ddf`): `modulos/bienes/src/aplicacion/conciliacionDePdfsDelActa.ts` (caso `esta`, línea 175; `versionesDe`, línea 178; plazo de lectura, línea 136; `warn` del error del almacén, línea 295).

## Notas

- Creada el 2026-12-18 por la sesión principal, a pedido de la sesión de revisión. Humana por el efecto legal. Va con su propia PR, no por un PR de plan.
- Quedan para la sección e (bajos de la misma revisión): el test no distingue la huella recalculada de la versión retenida de su metadato; ningún registro aísla su error (mismo patrón que T1-346); la migración 0014 no tiene test propio.
