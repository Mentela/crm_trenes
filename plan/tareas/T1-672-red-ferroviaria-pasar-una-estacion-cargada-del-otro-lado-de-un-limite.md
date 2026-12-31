---
id: T1-672
titulo: Red ferroviaria: pasar una estación cargada del otro lado de un límite
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-611, T1-660]
requisitos: [REQ-RED-022]
requiere_humano: true
---

## Objetivo

Una estación cargada por error del otro lado de un límite de la concesión no se puede arreglar corrigiendo su km: la ruta lo rechaza, porque cambia si es parte de lo concesionado. Hay que poder hacerlo antes del acta, que después no se corrige.

## Criterio de aceptación

- Se puede pasar **solo antes de registrar el acta,** con motivo y con auditoría. Con un acta pendiente o confirmada da 409 (tests, también con un acta que se registra a la vez).
- La respuesta dice de qué lado estaba y a cuál pasa. Sin la confirmación expresa en el pedido sigue dando 422 (test).
- El dato equivocado no se borra: queda con su motivo y sale en la lista de correcciones ([T1-660](T1-660-red-ferroviaria-quien-confirma-el-acta-ve-todas-las-correcciones.md)). La estación conserva su identidad (test).
- El acta la congela del lado correcto (test).
- Tests por ruta, atendidos con `crm_app`. OpenAPI y `SPEC.md` al día.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-022; contrato 5.4.2 y 9.6.7

## Notas

- **Sensible, prioridad media, antes de la primera toma de posesión.** Al cerrarla lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Si hay que cambiar `plataforma/red`, eso va primero, en su propia tarea.
- Decidida por la sesión de revisión en la PR #661, 2026-12-31, por delegación.
