---
id: T1-644
titulo: Base: la exportación completa escribe por partes y no falla por tamaño
etapa: 1
modulo: plataforma/db
estado: lista
depende: []
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

`@crm/db` junta cada lote de filas en un solo texto antes de escribirlo. Con filas muy grandes, como el contenido de un inventario inicial, ese texto puede pasar el máximo que admite Node y la exportación falla. Es la entrega obligatoria al terminar la concesión (técnico 9.2.6): no puede fallar por la cantidad de datos.

## Criterio de aceptación

- El archivo se escribe por fila o por partes, sin armar un solo texto con todo el lote, en CSV y en JSON.
- Un test pasa el límite de 512 MB en un lote, o mide que la memoria no crece con la cantidad de filas. Visto en rojo antes.
- El archivo sale igual, byte a byte, y su huella también (test que compara con la forma anterior).
- Si la escritura falla por la mitad, no queda el archivo a medias, como hoy.
- La nota dice cuánta memoria usa con 50.000 bienes por línea y tres líneas, medida con la exportación real, y qué límite queda para una sola fila.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-011; técnico 9.2.6
- `plataforma/db/src/exportacion.ts`, donde arma `bloque`

## Notas

- **Sensible, prioridad media.** Va antes de producción. Al cerrarla lleva la sección «Para la revisión final»: tema 7 (Exportación completa).
- **De dónde sale:** la revisión de la PR #639 ([T1-509](T1-509-exportacion-el-inventario-inicial-y-el-informe-conjunto-salen-sin-los-reservados.md)) midió un pico de 3,2 GB sin los reservados y 4,5 GB con ellos, con 50.000 bienes por línea y tres líneas. Que falle por encima de unos 200.000 bienes en total es un cálculo; no se probó.
- Pedida por la sesión de revisión, 2026-12-30, por delegación.
