---
id: T1-626
titulo: Bienes: cruces al cerrar el informe, importar un anexo y editar un reclamo
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-369]
requisitos: [REQ-BIE-006, REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Dos operaciones simultáneas sobre los mismos bienes pueden trabarse entre sí y responder 500, y una tercera puede dejar asentada una calificación vieja. Los tres casos ya estaban antes de [T1-369](T1-369-bienes-el-congelamiento-del-inventario-inicial-marca-las-constataciones-anteriores-a-la-tdp.md). Cerrar el informe conjunto es requisito para congelar el inventario. **Va antes de la primera toma de posesión.**

## Criterio de aceptación

- Cerrar el informe conjunto de una línea con ocupaciones mientras se edita uno de sus bienes no da 500. Hoy la base corta una de las dos (40P01).
- Importar un anexo con una fila duplicada mientras se edita el bien original tampoco. Hoy pasa lo mismo.
- Editar un reclamo con fecha de hoy mientras otra persona cambia el estado de su bien asienta la calificación correcta en la respuesta, la auditoría y el evento. Se vio leyendo el código: primero se reproduce; si no pasa, se explica por qué.
- Todos los caminos toman los candados en el orden escrito en `SPEC.md`. Si alguno espera, termina o responde 409 con un motivo claro, sin guardar nada.
- Un test con barrera por caso, en rojo antes del cambio.
- Tests por ruta, atendidos con `crm_app`, vistos en rojo antes. OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-BIE-006 y REQ-BIE-007; contrato 9.6.7.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Decidida por la sesión de revisión en la PR #618, 2026-12-29, por delegación.
