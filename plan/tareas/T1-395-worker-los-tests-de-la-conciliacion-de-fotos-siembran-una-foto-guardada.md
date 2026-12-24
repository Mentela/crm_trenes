---
id: T1-395
titulo: Worker: los tests de la conciliación de fotos siembran una foto guardada
etapa: 1
modulo: apps/worker
estado: bloqueada
depende: [T1-393]
requisitos: [REQ-BIE-005]
requiere_humano: false
---

## Objetivo

Desde [T1-393](T1-393-bienes-prioridad-alta-la-conciliacion-de-fotos-no-marca-nada-si-el-almacen-no-es-el-correcto.md) la conciliación no marca `fallida` ninguna foto si no hay una `guardada` con la que comprobar el almacén. Los dos tests de `apps/worker/src/conciliarFotos.test.ts` siembran solo una pendiente y exigen el comportamiento anterior: fallan con el código de T1-393. Hay que darles el escenario que ahora corresponde, sin perder lo que prueban.

## Criterio de aceptación

- Los dos tests siembran además una foto `guardada` con su versión (nace `pendiente` y pasa a `guardada` con un `update`, antes de romper la escritura). El almacén de prueba la devuelve con esa versión, en COMPLIANCE y retenida hasta la mínima; para las demás claves sigue respondiendo que no están.
- Las claves consultadas en la primera corrida son, en orden y sin otras: la guardada, la pendiente (al mirar el lote) y la pendiente (al conciliarla).
- No se quita ni se afloja ningún otro assert: la foto perdida queda `fallida`; con la escritura rota el trabajo queda `failed` con `ConciliacionConErrores` y sin reintento, la foto sigue `pendiente`, y se concilia al corregir la causa.
- Solo cambia ese archivo. `pnpm verificar` en verde con el código de T1-393.

## Fuentes

- Contrato 6.3.5; ADR 0002; REQ-BIE-005 ([plan/requisitos/BIE.md](../requisitos/BIE.md)).

## Notas

- **Bloqueada: una persona tiene que decidir cómo entra.** No se puede integrar por separado: sin el código de T1-393 estos tests nuevos fallan (se consulta una sola clave), y sin estos tests T1-393 no pasa CI. Lo más simple es autorizar que este cambio entre en la PR de T1-393 (#420), aunque se salga de `modulos/bienes`.
- Al abrirla se probó el ajuste en local sobre la rama de T1-393, sin commitearlo: los dos tests pasan.
