---
id: T1-70
titulo: Red ferroviaria: desafectación y afectación de tramos con reloj de 30 días
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-17, T1-41, T1-120]
requisitos: [REQ-RED-032]
requiere_humano: true
---

## Objetivo

Registrar los pedidos de desafectación de tramos ante el Concedente, con su reloj de respuesta, y el cambio de alcance que produce un acto de desafectación o afectación. Cambia el alcance de la concesión y es un pedido ante el Concedente: lo aprueba una persona.

## Criterio de aceptación

- Un pedido sobre un tramo con un pedido de Obra Adicional en curso se rechaza.
- El pedido abre un reloj de 30 días corridos para la respuesta del Concedente.
- Una desafectación o afectación aprobada cambia el alcance desde la fecha del acto, conserva la historia y el tramo deja de contarse en los totales y en la capa de la concesión desde esa fecha.
- Pasa REQ-RED-032 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- Contrato 6.2.1, 6.3.1 a 6.3.7 y 7.4.1; circular 5, C62

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.

### Plan (T1-70)

1. Dominio puro (`src/dominio/desafectacion.ts`, con tests): reloj de 30 días corridos (contrato 6.3.4) y su estado a una fecha, validación del pedido y de la respuesta, y el cruce de un tramo con las obras adicionales en curso (6.3.1).
2. Migración `0015-desafectacion-de-tramos.sql` (con test de la base): pedidos con el vencimiento exigido por la base, respuesta única por trigger, tramos del pedido, sin DELETE ni TRUNCATE y permisos de `crm_app`.
3. Casos de uso (`src/aplicacion/desafectacion.ts`, integración contra la base): `pedirDesafectacion`, `responderPedidoDeDesafectacion`, `desafectarTramo` (6.3.6 y 6.3.7), `afectarTramo` (6.2.1) y las lecturas `pedidosDeDesafectacion` y `kmConcesionadosALaFecha`; eventos nuevos en `contratos.ts` y `SPEC.md`.

### Qué se hizo

- **Pedido**: guarda la comunicación, las razones, el día del pedido y `venceEl` (día del pedido + 30, corridos; la base exige el mismo cálculo). Rechaza un tramo con una obra adicional en curso que comparte km (`obra-adicional-en-curso`, 409), un tramo que ya está en otro pedido sin respuesta (`pedido-en-curso`, 409, también en paralelo: los tramos se bloquean), un tramo que no rige el día del pedido y tramos de dos líneas. Publica `red-ferroviaria.desafectacion-pedida`.
- **Respuesta del Concedente**: aprobada o rechazada, con acto no anterior al pedido; se registra una sola vez y detiene el reloj. Aprobada, cada tramo recibe la baja desde la fecha del acto con un cambio `desafectacion` (REQ-RED-033) y publica `red-ferroviaria.tramo-desafectado`; todo o nada. Publica `red-ferroviaria.desafectacion-respondida`.
- **Desafectación por acto** (`desafectarTramo`, sin pedido) y **afectación** (`afectarTramo`: `registrarTramo` con origen `acto-de-afectacion` desde la fecha del acto y un cambio `afectacion`).
- **Alcance a una fecha**: la historia se conserva (la versión guarda su vigencia); los tests muestran que el tramo sigue en `tramosALaFecha`, en la capa de la concesión y en `kmConcesionadosALaFecha` (totales nuevos por línea) el día anterior al acto y deja de estar desde el acto.
- REQ-RED-032 pasa a `Estado: hecho` (tests en `dominio/desafectacion.test.ts`, `aplicacion/desafectacion.test.ts` y `db/desafectacion.test.ts`). Línea nueva en `docs/arquitectura.md` con el patrón del pedido con reloj y respuesta única.

### Decisiones y pendientes

- **Obras adicionales**: OBR (etapa 4) no existe. Siguiendo el patrón ya documentado en `docs/arquitectura.md` (la TdP y las obras comprometidas de `claseDeVia.ts`), quien pide informa las obras adicionales en curso de la línea (lista obligatoria, puede ser vacía) y el pedido las guarda como constancia. Cuando exista OBR, conviene leerlas de su puerto en vez de recibirlas: queda para esa tarea.
- **Reloj sin `@crm/plazos`**: el módulo no depende de `@crm/plazos`, y sumarla cambiaría el `pnpm-lock.yaml` de la raíz (fuera del alcance). Como el plazo es de días corridos a fecha civil, se calcula en el dominio y la base lo verifica. No hay aviso al vencer (worker): REQ-RED-032 no lo pide; REQ-BIE-011 sí, para BIE.
- **Desafectación entera**: se desafecta el tramo completo; para una parte, primero se cambian sus progresivas («Interpretación: validar con el asesor»). La intervención previa de ADIF o AABE (6.3.4) va en el acto de la respuesta; no se registra aparte.
- **Sin rutas HTTP ni pantallas**: la tarea no las pide; las escrituras del módulo hoy no tienen rutas. Quedan para otra tarea (con permiso de escritura propio), igual que el aviso del vencimiento.
- Las situaciones, responsables y capas que quedan sobre km desafectados no se cierran: todas sus lecturas parten de los tramos que rigen a la fecha, así que dejan de contarse solas.
- Una respuesta aprobatoria no vuelve a tocar un tramo que el Concedente ya desafectó por su cuenta para esa fecha (sin esto, la respuesta no se podía registrar).
- **Revisión**: la sesión no tiene herramienta para lanzar subagentes; se revisó el diff siguiendo los criterios de `revisor-codigo` y `revisor-seguridad` (SQL siempre parametrizado, sin rutas ni datos personales en los eventos ni en las lecturas). Hallazgo corregido: el caso del tramo ya desafectado de arriba, con su test.
- `requiere_humano: true`: cambia el alcance de la concesión; la PR la aprueba una persona.

### Correcciones de la revisión (PR #197)

- **Vencimiento en día inhábil** (contrato 1.2.1.15: si el plazo vence en día inhábil, pasa al Día Hábil siguiente): `venceLaRespuesta` usa `sumarDiasCorridos` de `@crm/plazos` con el calendario de hábiles administrativos; `pedirDesafectacion` recibe `{ calendario }` (como `calendarioAdministrativo` en AMB y SUC, con puentes y asuetos cargados) y por omisión usa los feriados nacionales. Se sumó `@crm/plazos` a las dependencias del módulo (y el `pnpm-lock.yaml`); queda sin efecto la nota «Reloj sin `@crm/plazos`» de arriba. El CHECK de `0015` (migración de esta misma rama, todavía no integrada, así que se corrigió en el lugar) pasa de `vence_el = pedido_el + 30` a `vence_el` entre `pedido_el + 30` y `+ 39`, de lunes a viernes: la base no conoce los feriados. El test del dominio que esperaba el sábado 2028-03-11 ahora espera el lunes 13. Tests nuevos: sábado, domingo, feriado, Viernes Santo con fin de semana, asueto inyectado y día hábil sin cambio (dominio, aplicación y base).
- **Baja propia del Concedente posterior a la aprobación**: `desafectarEn` con `omitirSiYaNoRige` ya no lanza `tramo-sin-vigencia` si el tramo tiene una baja posterior a la fecha de la aprobación; la respuesta se registra y el pedido no queda abierto para siempre. La baja de una versión se pone una sola vez (trigger `baja` de `0001`), así que el tramo conserva la que dispuso el Concedente; la fecha de la aprobación queda en la respuesta del pedido. Adelantar esa baja cambiaría la inalterabilidad de la historia: sería un ADR aparte.
- **Tramos de un pedido respondido**: trigger `before insert` en `tramos_de_pedidos_de_desafectacion` que rechaza (42501) agregar tramos a un pedido con respuesta; lee el pedido `for share` para esperar una respuesta en paralelo. Test con SQL directo como `crm_app`.

### Correcciones de la segunda revisión (PR #197, sesión 2026-12-01, por delegación de Lorenzo)

Decididas por delegación de Lorenzo en la sesión de revisión del 2026-12-01 sobre `1954667`:

1. **`cambiarProgresivas` con un pedido abierto** (medio): un tramo en un pedido de desafectación sin respuesta ya no cambia sus progresivas (`pedido-en-curso`, 409; contrato 6.3.4). Antes, la versión nueva hacía que la aprobación fallara con `cambio-invalido` y el pedido no se podía responder nunca. La afectación (6.2.1) no tiene pedido abierto: es un acto que da de alta el tramo en el momento, así que no hay nada que chequear de ese lado. El bloqueo de la última versión serializa el cambio con `pedirDesafectacion`. Tests (REQ-RED-032) en `aplicacion/desafectacion.test.ts`: el 409 sin dejar nada y la aprobación posterior; respondido el pedido, las progresivas se vuelven a poder cambiar.
2. **Tramo ya dado de baja en la aprobación** (medio, sin ADR): el alcance no cambia (la baja del Concedente ya rige, 6.3.6 y 6.3.7), pero la omisión queda explícita en la respuesta, en el evento `desafectacion-respondida` y en la auditoría: `respuesta.omitidos` = `[{ tramoId, bajaEl, acto, detalle }]`, con «Tramo <id> ya dado de baja el <fecha> (<acto>): la aprobación no lo toca». Es un campo opcional de `RespuestaAlPedidoDeDesafectacion` (tipo nuevo `TramoOmitidoEnLaAprobacion` en `contratos.ts`): el evento sigue en la versión 1 sin romper a sus consumidores. No se guarda en columnas del pedido: la lectura `pedidosDeDesafectacion` no lo reconstruye; la constancia durable es la auditoría. Test de que la omisión queda visible en los tres lugares.
3. **Pedido de un tramo con cualquier baja** (bajo): `pedirDesafectacion` rechaza con `tramo-sin-vigencia` (422) un tramo cuya última versión ya tiene baja, aunque rija después del `pedidoEl`. Test.
