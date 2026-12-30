---
id: T1-590
titulo: Bienes: lo que el almacén contesta mal al leer un archivo queda pendiente o da error
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-565, T1-575]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

Al cerrar a mano la revisión de un archivo que no coincide, bienes lo lee del almacén y guarda qué encontró. [T1-565](T1-565-bienes-el-cierre-manual-guarda-siempre-la-huella-del-archivo-encontrado.md) cubre los casos comunes. Quedan respuestas raras del almacén en que se toma una huella que no es la del archivo, o el pedido no se puede cerrar nunca.

## Criterio de aceptación

- Una página de error con estado 200 y sin metadato no se toma por el archivo.
- Un archivo comprimido, con metadato, que descomprimido pasa el máximo: error, y sigue pendiente.
- Un archivo con metadato, más largo que lo registrado, que no termina de bajar: hay una salida que no lo deja pendiente para siempre, o la nota explica por qué no se puede y lo deja como límite.
- Con metadato y sin largo declarado, si lo leído pasa lo que dijo la consulta previa: error, y sigue pendiente. Puede cambiar un assert de [T1-533](T1-533-bienes-bajar-el-tope-de-tamano-no-marca-como-distinto-un-pdf-del-acta.md): la nota dice qué exigía y por qué cambia, y se sigue cortando la lectura en el mismo lugar.
- El tamaño encontrado se guarda también cuando se conoce por el metadato. Si el tope cambia entre pedir y confirmar, eso no da 409.
- Tests por ruta con un almacén que contesta cada cosa, en rojo antes. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; REQ-BIE-005.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 9 (Evidencias que no se pueden borrar).
- Prioridad de desarrollo baja y sin condición de fecha: son respuestas que un almacén sano no da.
- Decidida por la sesión de revisión en la PR #589, 2026-12-29.
