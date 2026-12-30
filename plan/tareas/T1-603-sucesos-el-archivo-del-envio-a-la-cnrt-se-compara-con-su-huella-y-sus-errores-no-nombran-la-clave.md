---
id: T1-603
titulo: Sucesos: el archivo del envío a la CNRT se compara con su huella y sus errores no nombran la clave
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-559]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

La ruta que entrega el archivo de un envío a la CNRT (`archivoDelEnvioALaCnrt`, `src/aplicacion/documentosALaCnrt.ts`) no compara lo que lee con la huella registrada, y si el almacén falla, el error puede llevar la clave del archivo a la respuesta. En bienes ya se corrigió ([T1-381](T1-381-bienes-la-lectura-del-inventario-y-del-reclamo-no-muestra-la-clave-ni-la-version-del-pdf.md)). Quien la baja puede creer que tiene lo que se envió cuando el archivo es otro.

## Criterio de aceptación

- Mismo orden y mismos errores que `modulos/bienes/src/aplicacion/descargaDeLosPdf.ts`: alcance, rol, lectura, huella contra la fila (`archivo_huella`), auditoría y entrega. No se importa de bienes: cada módulo tiene lo suyo.
- Un archivo que falta, uno con otro contenido y un almacén que no contesta dan errores distintos en el log. Ni la respuesta ni el log llevan la clave, la versión o el bucket.
- Se revisa qué hace la ruta con `HEAD`, y la respuesta lleva `cache-control: no-store` y `x-content-type-options: nosniff`.
- Se revisan las demás rutas de sucesos que entregan un archivo guardado: la nota las lista y dice cuáles cambian.
- Tests por ruta, atendidos con `crm_app`, vistos en rojo antes. OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-SUC-014; Ley 25.326, art. 9.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #604, 2026-12-29, por delegación.
