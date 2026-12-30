---
id: T1-615
titulo: Bienes: comprobar que el almacén es el del sistema antes de hablar de manipulación
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-372]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Si la API apunta a otro almacén, vacío, la verificación acusa a todos los documentos de haber sido alterados. **Va antes de la primera toma de posesión.**

## Criterio de aceptación

- Con el criterio de [T1-393](T1-393-bienes-prioridad-alta-la-conciliacion-de-fotos-no-marca-nada-si-el-almacen-no-es-el-correcto.md) y [T1-400](T1-400-bienes-prioridad-alta-la-conciliacion-de-los-pdf-del-acta-no-marca-nada-si-el-almacen-no-es-el-correcto.md): si el almacén no es el del sistema, la verificación corta y lo dice, sin marcar nada como alterado.
- Tests por ruta, atendidos con `crm_app`, vistos en rojo antes. OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-BIE-006; contrato 9.6.7.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Decidida por la sesión de revisión en la PR #612, 2026-12-29, por delegación.
