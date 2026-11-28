---
id: T1-96
titulo: Acceso: respuesta de la AR que observa o rechaza el convenio modelo, fecha de presentación de un reemplazo y convenios a ajustar
etapa: 1
modulo: modulos/acceso
estado: hecha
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

- 2026-11-28, implementación (agente T1-96). Plan: (1) tests de dominio e integración con el requisito en el título; (2) migración nueva `0004-respuesta-de-la-ar-y-fecha-del-reemplazo.sql` (la 0003 no se edita); (3) dominio y casos de uso; (4) ruta HTTP, contratos y SPEC.md del módulo.
  - Respuesta de la AR: `POST /acceso/{procedimiento,convenio-modelo}/versiones/:id/respuesta` con `resultado` (`observada` o `rechazada`), `respondidaEl` y `constancia`, solo sobre una versión `presentada`. La versión pasa a `observada` o `rechazada` (estados finales: no rigen, no se aprueban ni se reemplazan; el cambio es otra versión). Audita `responder` y publica `acceso.version-respondida` v1 (con `enPlazo`). Dentro de los 15 DH el silencio queda `observada_en_plazo` o `rechazada_en_plazo`.
  - Respuesta tardía («Interpretación: validar con el asesor»): no borra que la versión fue utilizable por silencio (los convenios firmados mientras tanto lo siguen siendo como hecho), pero deja de regir desde que se registra. Es lo más prudente para no firmar con un modelo rechazado; el pliego no dice qué efecto tiene.
  - Reemplazo: columna `reemplazada_el` (fecha de presentación o aprobación de la versión nueva ante la AR; los reemplazos anteriores se completan en la migración) y el silencio se calcula con ella, no con `reemplazada_en` (la carga). Una presentación que reemplaza a la pendiente no puede ser anterior a ella (422), salvo que sea una corrección.
  - Corrección de una fecha mal cargada: la versión nueva se presenta con `correccion` (motivo); reemplaza a la presentada pendiente desde la propia presentación de esta, que queda sin efecto (nunca utilizable por silencio) sin editar ninguno de sus datos (`version_inmutable` ampliado). Sin presentada pendiente, 409. Ojo: si con la versión corregida ya se firmaron convenios, quedan «a ajustar» al aprobarse un modelo.
  - Convenios a ajustar: firmado con una versión utilizable por silencio, solo se ajusta a una aprobada de número mayor (SQL y dominio con la misma regla).
  - Se actualizó `src/http/plugin.test.ts` para sumar las dos rutas nuevas a la lista esperada (cambio de especificación, no un test aflojado).
  - `requiere_humano: true`: los textos y plazos con efecto legal (en particular la interpretación de la respuesta tardía y de la corrección) los valida una persona.
