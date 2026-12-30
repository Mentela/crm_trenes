---
id: T1-616
titulo: Bienes: tope de la verificación del reclamo por usuario
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-601, T1-372]
requisitos: [REQ-BIE-006, REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Cada verificación de un reclamo lee todos sus PDF del almacén, sin límite de pedidos. **Va antes de darle acceso a la CNRT con datos reales y, a más tardar, antes de la primera toma de posesión.**

## Criterio de aceptación

- Un tope por usuario con el esquema de [T1-294](T1-294-bienes-la-verificacion-del-inventario-inicial-no-crece-sin-cota-ni-frena-la-carga-del-acta.md): se autoriza antes de contar, el exceso responde 429, el rechazo se audita una vez por ventana y la tabla no crece sin límite.
- No hay máximo de comunicaciones por reclamo: son prueba. Se limita el trabajo de cada verificación. Si no revisa todo, dice qué quedó sin revisar y nunca responde íntegro.
- Se resuelve el límite medido en [T1-372](T1-372-bienes-la-verificacion-de-la-constatacion-del-reclamo-mira-el-historial-de-la-clave-de-cada-pdf.md): el registro entra entero hasta 170 comunicaciones y resumido hasta 493 sanas; manipuladas, 179 y 275.
- Tests por ruta, atendidos con `crm_app`, vistos en rojo antes. OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-BIE-006 y REQ-BIE-007.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 10 (Límites de uso).
- Decidida por la sesión de revisión en la PR #612, 2026-12-29, por delegación.
