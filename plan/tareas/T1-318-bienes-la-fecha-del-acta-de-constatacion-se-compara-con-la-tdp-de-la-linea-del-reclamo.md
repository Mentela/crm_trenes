---
id: T1-318
titulo: Bienes: la fecha del acta de constatación se compara con el Acta de TdP de la línea del reclamo, también para un bien dado de alta después del congelamiento
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-253, T1-313]
requisitos: [REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Seguimiento con efecto legal de la sesión de revisión del 2026-12-15 sobre la PR #319 (T1-253, `993653a`, ya integrada en `desarrollo`), ítem d. T1-253 hace que la fecha del acta de constatación no sea anterior al reclamo ni al Acta de TdP de su línea de base. Pero `limitesDe` (`modulos/bienes/src/aplicacion/constatacionDelReclamo.ts:108`) toma la fecha de la TdP de `reclamo.evaluacion.fechaDelActa`, que sale de `lineaDeBaseEnSql(r.bien_id, r.empresa_id)` (`src/aplicacion/reclamos.ts:251`, `consultaDeReclamos`; `src/aplicacion/inventarioInicial.ts`): busca el inventario inicial que **contiene al bien**, no el de la **línea** del reclamo. Un bien dado de alta después de congelar el inventario inicial de su línea no está en el contenido del inventario, así que `fechaDelActa` es `null` y el acta se compara solo con el reclamo: se acepta un acta fechada antes de la TdP de esa línea.

Decidido por la sesión de revisión, por delegación de Lorenzo (2026-12-15): el límite de la fecha del acta es el Acta de TdP de la línea del reclamo (contrato 9.6.7 y 5.4.2).

## Criterio de aceptación

- **El límite sale de la línea del reclamo.** `limitesDe` toma `fechaDeLaTdp` del inventario inicial congelado de la **línea del reclamo** (`bienes.inventarios_iniciales` por `empresa_id` y `linea`, con su índice `inventarios_iniciales_por_linea`; el primero por `fecha_del_acta` e `id`, como `lineaDeBaseEnSql`), esté o no el bien en su contenido. Lo usan las dos comprobaciones de `adjuntarActaDeConstatacion`: la de antes de los candados (`validarConstatacion`) y la de la fila tomada (`faltaPorFechaAnterior(datos.fechaDeConstatacion, limitesDe(actual))`). Cada regla cita su artículo (`// Contrato 9.6.7: …`).
- **La calificación no cambia.** La línea de base con que `calificarReclamo` da o no el escudo del 9.6.7 (`evaluacion`, que necesita el estado inicial del bien) sigue siendo la del bien: esta tarea solo cambia contra qué fecha se mide el acta. Si la respuesta HTTP del reclamo tiene que exponer la fecha nueva, la PR lo explica y el OpenAPI lo documenta; si no, no se agrega.
- **Tests con `REQ-BIE-007` en el título**, contra PostgreSQL real y por HTTP en `src/http/constatacionDelReclamo.test.ts`: con el inventario inicial de la línea congelado (Acta de TdP en la fecha T) y un bien de esa línea **dado de alta después del congelamiento** (fuera del contenido del inventario), un reclamo sobre ese bien con fecha anterior a T:
  - un acta fechada entre la fecha del reclamo y T da 422 `constatacion-incompleta` con la falta en `fechaDeConstatacion`, el cuerpo nombra el Acta de TdP y su fecha, el almacén no recibe el PDF (la cuenta de subidas no cambia) y el reclamo queda sin constatación (hoy se adjunta: el test falla sin el cambio);
  - un acta fechada en T o después se adjunta.
  - Si el alta del reclamo no admite una fecha anterior a T para ese bien, la PR lo explica y prueba lo que sí se puede (que `limitesDe` da T para ese reclamo, por la aplicación) y deja dicho en `SPEC.md` por qué el caso no se da por HTTP.
  - Que la segunda comprobación (con la fila tomada) también usa la TdP de la línea, si los tests de T1-313 no lo cubren ya con su barrera.
- Los tests existentes no cambian de título ni de asserts (en particular «REQ-BIE-007: un acta fechada antes del reclamo o antes del Acta de TdP da 422 `constatacion-incompleta` …» de T1-253, los de T1-313 y «sin inventario inicial congelado solo se compara con el reclamo, y la falta no inventa una TdP» de `src/dominio/constatacion.test.ts`). `modulos/bienes/SPEC.md` dice que el límite es la TdP de la línea del reclamo y por qué. Nada cambia fuera de `modulos/bienes`. `pnpm verificar` pasa.

## Fuentes

- Mensaje de la sesión de revisión del 2026-12-15 sobre las PR #319 y #320 («Lista para integrar»), seguimiento con efecto legal d; decisión por delegación de Lorenzo.
- Contrato 9.6.7 y 5.4.2; anexo IV 7; [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md); REQ-BIE-007.
- `origin/desarrollo` (`442bcec`): `modulos/bienes/src/aplicacion/constatacionDelReclamo.ts` (`limitesDe`, línea 108; `adjuntarActaDeConstatacion` y sus dos comprobaciones), `src/aplicacion/reclamos.ts` (`consultaDeReclamos`, línea 251; `reclamoDe`), `src/aplicacion/inventarioInicial.ts` (`lineaDeBaseEnSql`), `src/dominio/constatacion.ts` (`faltaPorFechaAnterior`, `LimitesDeLaConstatacion`), `db/migraciones/0006-inventario-inicial-y-linea-de-base.sql` (`inventarios_iniciales.linea`) y `src/http/constatacionDelReclamo.test.ts`.

## Notas

- Creada el 2026-12-15 por [T1-316](T1-316-plan-seguimientos-de-las-pr-319-a-323.md).
- **Humana:** cambia la regla de una constatación con efecto legal (contrato 9.6.7, ADR 0017) y depende de T1-253, humana (ninguna automática depende de una humana, ADR 0012 §1).
- **Depende de [T1-313](T1-313-bienes-la-segunda-comprobacion-de-la-fecha-del-acta-con-la-fila-tomada-y-el-camino-sin-tdp-probados.md)** para no chocar: las dos tocan `src/http/constatacionDelReclamo.test.ts` y la segunda comprobación de `adjuntarActaDeConstatacion`. Con T1-313 integrada, sus tests de la fila tomada (congelar el inventario o cambiar el bien en paralelo) tienen que seguir pasando con la TdP de la línea: si alguno deja de pasar, la PR lo explica (no se aflojan).
- [T1-307](T1-307-bienes-la-edicion-del-reclamo-autoriza-antes-del-candado-y-las-esperas-de-la-constatacion-tienen-tope.md) y [T1-311](T1-311-bienes-la-subida-del-pdf-de-la-constatacion-se-corta-con-su-plazo-sin-reintentos-del-cliente-s3.md) también tocan `constatacionDelReclamo.ts`, en otras funciones: si alguna entra antes, se rebasa.
