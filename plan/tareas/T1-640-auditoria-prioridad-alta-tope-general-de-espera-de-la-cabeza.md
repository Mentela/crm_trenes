---
id: T1-640
titulo: Auditoría: prioridad alta: tope general de espera de la cabeza en `auditar()`
etapa: 1
modulo: plataforma/auditoria
estado: lista
depende: [T1-645, T1-646]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Toda escritura auditada espera la cabeza de la cadena sin límite y con su conexión tomada (`plataforma/auditoria/src/auditar.ts:31-49`). La API tiene diez conexiones (`apps/api/src/arranque.ts:191`): con diez esperando, no contesta nada. Hace falta un tope.

## Criterio de aceptación

- `auditar()` espera la cabeza con un tope. Al vencer, la operación entera se revierte y falla con un `ErrorDeDominio` 503 `auditoria-ocupada`, que lleva en `reintentarEnSegundos` los segundos a esperar, como el de bienes. **Nunca se guarda algo sin auditar** (tests: con la cabeza tomada, ni la escritura del módulo, ni su evento, ni el registro quedan en la base, también si quien llama atrapa el error).
- Usa `statement_timeout` sobre `tomar_cabeza()` y no `lock_timeout`, que se aplica a cada candado y no a la suma (test con dos transacciones encadenadas sobre la cabeza: contesta sin pasarse del tope).
- El `statement_timeout` no queda puesto en el resto de la transacción: vuelve al valor que tenía, también si quien llama había puesto uno (tests). Un tope más corto del que llama se respeta.
- **Diez escrituras esperando no dejan a la API sin conexiones:** con la cabeza tomada, una lectura contesta en cuanto vence el tope, que es menor que los 5 s que se espera una conexión (test).
- Un trabajo del worker que recibe este error falla y se reintenta con las reglas de su cola; no se da por hecho (test con un suscriptor).
- El valor del tope está en un solo lugar, con su motivo y con lo que tardan hoy las transacciones más largas que auditan (el acta, el inventario inicial y las exportaciones): no puede hacer que fallen en uso normal.
- Tests vistos en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md), lo medido con los dos topes; ADR 0001
- `modulos/bienes/src/aplicacion/constatacionDelReclamo.ts:229-260` (`AuditoriaOcupada`, `auditarConTope`) y `cierreManual.ts:44-54` (guarda y repone el valor anterior): antecedentes

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final», tema 6 (Auditoría encadenada y anclas).
- Decidida por la sesión de revisión, por delegación, 2026-12-30 (`plan/decisiones.md`). **Va antes de producción.** [T2-95](T2-95-auditoria-leer-las-consultas-de-varios-modulos.md) tiene su propio plazo para las consultas y no la reemplaza.
- **El encabezado `Retry-After` no se pone acá:** hoy lo pone cada ruta. Para las demás lo hace [T1-642](T1-642-api-prioridad-alta-retry-after-desde-el-manejador-comun.md), que espera a esta.
- **El vencimiento da `57014` y no `55P03`.** Bienes traduce solo `55P03` (`esCandadoVencido`): sigue con su `lock_timeout`, que es otro. Si algo suyo cambia de respuesta, se dice y va en otra tarea.
- **Un intento rechazado que se audita aparte** (`constatacionDelReclamo.ts`, `conElIntentoAuditado`) hoy espera sin tope a propósito. Con este cambio puede quedar sin registro: hay que probar que contesta 503 y que lo dice el log.
