---
id: T1-96
titulo: Acceso: respuesta de la AR que observa o rechaza el convenio modelo, fecha de presentación de un reemplazo y convenios a ajustar
etapa: 1
modulo: modulos/acceso
estado: lista
depende: [T1-80]
requisitos: []
requiere_humano: true
---

## Objetivo

Cerrar lo que quedó de la revisión de la PR #80 (T1-80) sobre el silencio positivo de 15 días hábiles del convenio modelo (técnico 5.4.2.3), que tiene efecto legal.

## Criterio de aceptación

- Se registra la respuesta de la AR que observa o rechaza una versión presentada, con su fecha y constancia; si llega dentro de los 15 días hábiles, la versión no queda utilizable por silencio ni vigente (test REQ-ACC-003).
- El reemplazo de una versión toma como fecha de presentación la `presentadaEl` de la versión nueva, no la fecha de carga; el estado del silencio se calcula con ella (test REQ-ACC-003). Si hace falta corregir una fecha mal cargada, se hace con una versión nueva auditada, sin romper la inmutabilidad (`version_inmutable`).
- Un convenio firmado con una versión utilizable por silencio no aparece «a ajustar» contra una versión aprobada anterior (test REQ-ACC-005).
- Toda escritura sigue pasando por `src/aplicacion/` en una transacción que audita y publica su evento; los cambios de esquema van en migraciones nuevas (una aplicada no se edita).
- Los tests de integración corren contra la base real, sin mocks de la base, y los que cubren un requisito lo nombran en el título.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md) (REQ-ACC-003 y REQ-ACC-005, ya `hecho`)
- Técnico 5.4.2.3; contrato 7.2.3.2; anexo IV 5.5

## Notas

- Creada por la sesión de revisión el 2026-11-28 con lo que quedó pendiente al integrar la PR #80 (comentarios de revisión en la PR).
- `requiere_humano: true`: textos y plazos con efecto legal, como T1-80.
