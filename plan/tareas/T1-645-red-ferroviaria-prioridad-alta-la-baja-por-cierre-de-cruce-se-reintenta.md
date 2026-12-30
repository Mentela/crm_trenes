---
id: T1-645
titulo: Red ferroviaria: prioridad alta: la baja por cierre de cruce se reintenta si la auditoría está ocupada
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: []
requisitos: [REQ-RED-014]
requiere_humano: true
---

## Objetivo

Cuando sucesos cierra un cruce irregular, la red lo da de baja sola. El suscriptor toma todo `ErrorDeDominio` como un rechazo definitivo. Con el tope de [T1-640](T1-640-auditoria-prioridad-alta-tope-general-de-espera-de-la-cabeza.md), una auditoría ocupada también es un `ErrorDeDominio` (503): la baja se perdería y el cruce seguiría figurando abierto. **Va antes de integrar T1-640.**

## Criterio de aceptación

Tests vistos en rojo antes.

- Si el caso de uso falla con un `ErrorDeDominio` de estado 500 o más, el suscriptor falla: no queda nada en `mensajes_rechazados` y el evento se reintenta. Entregado otra vez, da la baja una sola vez. El test simula el 503, porque el tope todavía no está.
- Un rechazo de verdad (4xx) sigue como hoy: `cruce-inexistente` o `baja-rechazada`, sin reintento.
- Se revisan los demás suscriptores y tareas del módulo que atrapan `ErrorDeDominio`: la nota dice cuáles son y por qué están bien.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-014; ADR 0003
- `modulos/red-ferroviaria/src/aplicacion/cierreDeCruce.ts`, el `catch` de `aplicar`

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Se reprodujo con el suscriptor real y la auditoría tomada por otra conexión.
- La encontró la revisión de la PR #641, 2026-12-30.
- **Qué se hizo:** en el `catch` de `aplicar`, solo un `ErrorDeDominio` de 4xx es un rechazo. Uno de 500 o más se propaga, como ya pasaba con un error de la base: la transacción se revierte entera, con la marca de recepción, y el evento se reintenta. No cambian los motivos, la base ni ningún test existente.
- **Cuántas veces se reintenta (`plataforma/eventos`, sin tocarla):** 9 intentos en total, el primero y 8 reintentos. La espera empieza entre 30 y 60 s, se duplica y llega a 1 h como máximo: entre 2 h 4 min y 3 h 3 min en total. Se comprobó con pg-boss real y un suscriptor que falla siempre con 503, con las esperas acortadas.
- **Si se agotan, la baja se pierde igual.** El trabajo queda `failed` en la cola `eventos-internos` y pg-boss lo borra a los 7 días. El evento ya figura despachado, nadie lo vuelve a encolar y no queda nada en `mensajes_rechazados`: solo los 9 errores en el log. El cruce sigue abierto en la red y hay que darlo de baja a mano. Haría falta que la auditoría esté ocupada en los 9 intentos. Pasa hoy lo mismo con un error de la base y con cualquier suscriptor: se resuelve en `plataforma/eventos`, no acá.
- **Los demás suscriptores y tareas del módulo:**
  - El de las precauciones de boletines (`precauciones.ts`, que todavía no corre) no atrapa ningún error: un 503 se propaga y se reintenta. Queda probado con la inclusión y la exclusión; esos dos tests ya pasaban.
  - El módulo no tiene tareas programadas (`tareas`, en `worker.ts`, está vacía).
- **Los demás `catch` de `ErrorDeDominio`:** ninguno más corre en el worker ni pierde trabajo con un 503.
  - `src/dominio/`: validan o calculan sin tocar la base, así que ahí no puede llegar un error de la auditoría.
  - `escrituraDelUsuario.ts` (dos): solo cambian un 404 por un 403. `eje.ts`: solo tres códigos de la calibración. Lo demás sigue de largo.
  - `pasosANivel.ts`, `enSuLugar`: envuelve una validación sin base y conserva el estado.
  - `actaDeTdP.ts`, `exigirPdfIntacto`: es una ruta para una persona. Envuelve solo la lectura del almacén, que no audita, y contesta que el PDF está alterado.
  - `cargaInicial.ts`, `enSuLugar`, también de una ruta: conserva el 503 y la carga se revierte entera, pero arma un error nuevo. Con T1-640 se perdería `reintentarEnSegundos`. Es de la carga de estaciones, que va en T1-647, igual que los `catch` de `conformidades.ts`.
- **Tests primero:** `src/aplicacion/suscriptoresConLaAuditoriaOcupada.test.ts`, con el despachador real y la auditoría tomada por otra conexión. El 503 se simula con un `statement_timeout` corto, que deja la transacción abortada como lo hará el tope. Sin el código fallaron los tres de la baja que esperan el reintento; el del cruce inexistente y los dos de las precauciones son controles. Usan `crm_worker` y no `crm_app`, que no puede escribir la marca de recepción: es el rol con el que corre.
- **Verificación:** con Node 24 y dos procesos: lint, tipos (del módulo, la API y el worker), límites y trazabilidad en verde. Enteros: `modulos/red-ferroviaria` 1812 tests, `apps/worker` 507 y `apps/api` 406; todos pasan. La corrida de todo el repo queda para el CI.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** alta
- **Qué cambió:** Cuando sucesos informa que se cerró un cruce irregular, la red lo da de baja sola. Si en ese momento la auditoría está ocupada, la baja ya no se toma como rechazada: no se guarda nada y se vuelve a intentar, hasta 9 veces en 2 o 3 horas. Cuando entra, entra una sola vez y con su registro de auditoría. Lo que se rechazaba por el contenido del aviso, como un cruce que no existe, se sigue rechazando igual y sin reintento. No cambió ningún test que ya estaba.
- **Por qué es sensible:** La baja y su registro en la auditoría tienen que quedar juntos o no quedar ninguno. Además, un cruce cerrado que sigue figurando abierto aparece en el listado de cruces no autorizados y nadie se entera de que falta la baja (SO-PE-001 V.3.3.4).
- **Qué mirar:** ¿Alcanza con 9 intentos en 2 o 3 horas? Si todos fallan, la baja no se hace y el único rastro es el log y un trabajo fallido que se borra a los 7 días. ¿Tiene que haber un aviso para quien opera el sistema, para este y los demás avisos entre módulos? Eso no se cambió: va en la plataforma de eventos.
- **Si está mal:** Un cruce cerrado seguiría abierto en la red, y habría que darlo de baja a mano. No se pierde el suceso ni se altera ningún registro ya guardado. Se corrige en una sola condición.
