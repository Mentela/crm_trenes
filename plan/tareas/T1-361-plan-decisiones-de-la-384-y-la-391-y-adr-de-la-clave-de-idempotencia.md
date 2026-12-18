---
id: T1-361
titulo: Plan: decisiones de la revisión de la #384 y la #391, ADR de la clave de idempotencia del alta, seguimiento de la #393 y la parte partida de T1-307
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan lo que dejaron las revisiones del 2026-12-18 que no alcanzaron a entrar en la PR #390 (T1-355). Esa PR se integró con el head 3addcda, antes de 587ece4, que traía las dos decisiones nuevas.

## Criterio de aceptación

- [`plan/decisiones.md`](../decisiones.md), «Aceptadas por delegación», dos filas del 2026-12-18, después de la de campos reservados:
  - «Envío retroactivo registrado dentro del plazo: cumple a la hora del registro, sin «a validar»» (PR #384, T1-172; contrato 24.3.1). Precisa la de los envíos retroactivos sin reemplazarla.
  - «Verificación del alta propia que no se pudo confirmar: por contenido, sin clave de idempotencia» (PR #391, T1-327; técnico anexo III.3).
- [`plan/handoff-cierre.md`](../handoff-cierre.md):
  - sección a, las mismas dos filas;
  - sección e, el bajo de la #393 en `rutasQueEscriben.test.ts:51-52` (el regex cuenta los `it(...)` comentados y los que están dentro de `describe.skip`) y los dos bajos de la #397 (el 429 sin OpenAPI y la lectura de MinIO con la transacción abierta en `inventarioInicial.ts:442-445`).
- [T1-358](T1-358-sucesos-un-envio-retroactivo-a-validar-lo-aprueba-o-rechaza-otro-usuario-con-cargo-validador.md): una nota con la precisión de la decisión. Sigue `bloqueada` hasta que se integre la #384.
- [T1-362](T1-362-sucesos-adr-propuesta-clave-de-idempotencia-de-las-altas.md) nueva (`modulos/sucesos`, humana, lista, depende de T1-327): ADR Propuesta de la clave de idempotencia del alta.
- [T1-363](T1-363-bienes-la-espera-de-la-cabeza-de-auditoria-da-503-la-huella-del-almacen-en-el-intento-y-tests-con-barrera.md) nueva (`modulos/bienes`, humana, lista, depende de T1-307): la segunda parte de T1-307, que se partió en la PR #395 (bajos 3 a 6 copiados sin aflojarlos). [T1-311](T1-311-bienes-la-subida-del-pdf-de-la-constatacion-se-corta-con-su-plazo-sin-reintentos-del-cliente-s3.md) suma T1-363 a `depende`.
- `node herramientas/tareas.mjs` sin errores.

## Fuentes

- Revisiones de la sesión de revisión de la #384 (head e35f220), la #391 y la #393 (2026-12-18).

## Notas

- Las filas de las decisiones nuevas citan esta tarea. Las que estaban en la rama de la #390 (587ece4) citaban T1-355; no llegaron a `desarrollo`.
