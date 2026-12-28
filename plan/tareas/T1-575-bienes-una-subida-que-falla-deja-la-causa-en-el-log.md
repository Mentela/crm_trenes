---
id: T1-575
titulo: Bienes: una subida que falla deja la causa en el log
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-557]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Seguimientos de [T1-557](T1-557-bienes-prioridad-alta-el-log-no-lleva-lo-que-contesta-el-almacen.md). Cuando falla la subida de una foto o de un PDF, el log dice siempre lo mismo (`foto-no-subida` o `archivo-no-subido`, 502): no distingue una credencial vencida de un bucket que no existe o de un corte. En los PDF de un reclamo la causa no queda en ningún lado. Ya pasaba antes de T1-557.

## Criterio de aceptación

- Una subida que falla deja un aviso del módulo con la clave del archivo, el código, el estado y el número del pedido, como los cierres. Vale para las fotos, los PDF del inventario y los de un reclamo. La respuesta a quien subió no cambia.
- La API no escribe las causas en general: sucesos todavía cuelga el error original ([T1-558](T1-558-sucesos-prioridad-alta-el-log-no-lleva-lo-que-contesta-el-almacen.md)).
- Una respuesta HTTP mal formada por la URL firmada queda con su nombre (`HTTPParserError`) y no como `TypeError`. `fetch` la pone sin `code`: el test la provoca con un servidor real, no la arma a mano.
- Un test que falle si se quita cada uno de estos controles de `errorDelAlmacen.ts`: `NOTFOUND`, el UUID como número de pedido, `Array.isArray(errors)`, el tope de causas y `ClaveCambiada`.
- Tests con la credencial vencida, el bucket inexistente y un corte, buscando también que no aparezcan el usuario, la clave de acceso ni lo firmado. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 6.1.5; Ley 25.326, art. 9; REQ-PLA-003.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #578, 2026-12-28, por delegación. Sin condición de fecha.
