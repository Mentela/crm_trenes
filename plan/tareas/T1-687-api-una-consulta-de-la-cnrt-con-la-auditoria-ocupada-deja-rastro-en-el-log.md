---
id: T1-687
titulo: API: una consulta de la CNRT con la auditoría ocupada deja rastro en el log
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-669]
requisitos: []
requiere_humano: true
---

## Objetivo

Las consultas de la CNRT y las de una ruta reservada se auditan antes de llegar al módulo. Si la auditoría está ocupada, contestan 503 y el log no dice quién preguntó.

## Criterio de aceptación

- En ese caso el log dice el id de la persona, el motivo y la ruta, sin la consulta de la URL ni nombres (test por ruta, con la cabeza tomada de verdad).
- El pedido sigue contestando 503 con su espera, sin mostrar nada.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; Ley 25.326, art. 9
- `apps/api/src/auditoria.ts` (`auditarConsultasEn`) y, como ejemplo, `modulos/acceso/src/aplicacion/criterios.ts` (`auditarConRastro`)

## Notas

- **Sensible, prioridad media, antes de cargar datos reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Propuesta al hacer [T1-669](T1-669-acceso-un-intento-rechazado-de-publicar-criterios-deja-rastro-en-el-log.md) (PR #675), 2026-12-31. Sale de leer el código: primero se reproduce.
