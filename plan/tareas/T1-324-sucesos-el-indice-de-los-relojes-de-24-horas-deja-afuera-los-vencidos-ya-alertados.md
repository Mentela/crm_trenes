---
id: T1-324
titulo: Sucesos: el índice de los relojes de 24 h deja afuera los vencidos ya alertados, para que el costo de la tarea no crezca con ellos
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-171]
requisitos: [REQ-SUC-004, REQ-SUC-005, REQ-SUC-006]
requiere_humano: false
---

## Objetivo

Seguimiento de la revisión independiente de la PR #329 (T1-171, ya integrada en `desarrollo`, `8eb284f`), 2026-12-15 (rendimiento).

T1-171 dejó de **devolver** los relojes vencidos ya alertados: `relojesPorAvisar` (`modulos/sucesos/src/aplicacion/alertasDeRelojes.ts:62`) los saca con un `not exists` sobre `alertas_de_reloj_del_suceso` (`:80-90`). Pero los sigue **visitando**: el índice parcial `relojes_de_24_horas_por_cursor` (`db/migraciones/0019-relojes-de-24-horas-por-cursor.sql:5-7`) tiene el mismo predicado que la consulta (abiertos: `cumplido_en is null and descartado_en is null`, y los tres tipos de 24 h), así que incluye todos los vencidos que nunca se cumplen. Cada corrida de `avisarRelojesDelSuceso` (`:101`, cada 5 minutos desde `src/worker.ts:86`) recorre en el índice todos los vencidos acumulados con `vence <= ahora + 6 h` y hace, por cada uno, la sonda del `not exists`: el costo crece sin techo con los vencidos ya alertados, aunque no haya nada que avisar.

## Criterio de aceptación

- **Marca en el reloj.** `relojes_del_suceso` suma una columna que dice que el reloj ya tiene la alerta de vencido (por ejemplo `alertado_vencido_en timestamptz`), que escribe `avisarSublote` (`alertasDeRelojes.ts:129`) en la **misma transacción** del sublote, solo para los relojes cuya alerta `vencido` quedó insertada (o ya existía: el `on conflict do nothing` de `una_alerta_por_estado` no la devuelve, y la marca igual tiene que quedar).
- **Índice y consulta.** Una migración nueva con el siguiente número libre del directorio (hoy `0020`; mirarlo al tomar la tarea) crea el índice por cursor `(vence, id)` con el predicado de la 0019 más `alertado_vencido_en is null`, borra el de la 0019 y completa la marca de los relojes que ya tienen su alerta `vencido` en `alertas_de_reloj_del_suceso` (mismo esquema). `relojesPorAvisar` suma `alertado_vencido_en is null` a su `where`, para que el planificador use el índice nuevo. El `not exists` se queda: sigue cubriendo la alerta `por_vencer` y las corridas a la vez.
- **Mismo resultado.** Lo que devuelve `relojesPorAvisar` y lo que escribe `avisarRelojesDelSuceso` no cambia. En particular, la edición del suceso que recalcula un reloj abierto (el `on conflict … do update set vence` de `src/aplicacion/sucesos.ts:571-581`) no puede dejar un reloj sin la alerta que hoy recibiría: si mueve `vence`, la tarea dice en Notas qué hace con la marca (por ejemplo, la borra cuando el nuevo `vence` es futuro) y lo fija con un test, o muestra por qué no hace falta (la alerta `vencido` ya existe por `una_alerta_por_estado` y no se vuelve a emitir).
- **Test con el requisito en el título** (por ejemplo `REQ-SUC-004: …` en `src/aplicacion/alertasDeRelojes.test.ts`): con N relojes vencidos ya alertados (N del orden de cientos) y ninguno por avisar, la consulta de `relojesPorAvisar` no los visita. Se mide con `EXPLAIN (ANALYZE, FORMAT JSON)` de la misma consulta (filas leídas del índice, o que el plan use el índice nuevo con 0 filas) o con un conteo equivalente; no con tiempos.
- **Sin cambiar asserts de los tests existentes** de `alertasDeRelojes.test.ts` (`:116`, `:139`, `:169`, `:187`, `:210`) ni de los demás tests del módulo. Si alguno tuviera que cambiar, la tarea pasa a humana y se dice por qué.
- `SPEC.md` (los relojes de 24 h, `modulos/sucesos/SPEC.md:30`) y el comentario de cabecera de `alertasDeRelojes.ts` dicen que un vencido ya alertado sale del índice.
- `pnpm verificar` en verde.

## Fuentes

- Revisión independiente de la PR #329 (T1-171, `8eb284f`), 2026-12-15.
- Técnico 8.3.1; contrato 7.6.4.1 y 24.3.1 (los relojes de 24 h).
- Código leído en `origin/desarrollo` (`8eb284f`): `modulos/sucesos/src/aplicacion/alertasDeRelojes.ts`, su test, `src/aplicacion/sucesos.ts`, `src/worker.ts`, `db/migraciones/0002-suceso.sql`, `0018-convenios-y-estado-de-situacion-al-corte.sql` y `0019-relojes-de-24-horas-por-cursor.sql`.

## Notas

- Creada el 2026-12-15 por [T1-322](T1-322-plan-seguimientos-de-las-pr-326-a-335.md).
- **Automática:** cambio del propio módulo, sin efecto legal: las alertas que salen son las mismas.
- El trigger `hora_de_carga_del_reloj` (0018, `:94`) corre en todo `update` de `relojes_del_suceso`: escribir la marca no cambia `cumplimiento_registrado_en` ni `descarte_registrado_en` (solo se tocan cuando `cumplido_en` o `descartado_en` pasan de nulos a no nulos), pero la tarea lo comprueba con el test.
- La app ya tiene `update` sobre la tabla (`0002-suceso.sql:256`): no hace falta otro grant.
- **Hecha (2026-12-16).** Plan y resultado:
  - Migración `db/migraciones/0024-relojes-de-24-horas-sin-vencidos-alertados.sql` (la 0020 quedó libre en el directorio, pero la 0023 la toma T1-144 en la PR #350 y se pidió usar la siguiente libre: 0024). Suma `relojes_del_suceso.alertado_vencido_en`, la completa desde las alertas `vencido` existentes (con su `avisado_en`), crea `relojes_de_24_horas_por_avisar (vence, id)` con el predicado de la 0019 más `alertado_vencido_en is null` y borra `relojes_de_24_horas_por_cursor`.
  - `alertasDeRelojes.ts`: la consulta sale a `consultaDeRelojesPorAvisar` (para medir su plan) y suma `alertado_vencido_en is null`; el `not exists` se queda. `avisarSublote`, en la misma transacción y después del insert, marca los relojes del sublote que tienen la alerta `vencido` (insertada ahora o ya existente). La marca va antes de auditar, igual que los demás casos de uso que tocan relojes (edición, cumplimientos, descarte), así todas toman primero las filas del reloj y después la cabeza de la auditoría y no se traban.
  - Edición del suceso (`sincronizarRelojes`, `sucesos.ts`): si el nuevo `vence` es posterior a ahora y el reloj no tiene la alerta `por_vencer`, borra la marca; si no, la deja. Así recibe la alerta de la hora 18 como antes y el sublote lo vuelve a marcar (la de vencido ya existe y no se repite). Si ya tiene las dos alertas, no puede recibir ninguna más y sigue fuera del índice. Lo fija el test «REQ-SUC-006: una edición que lleva al futuro el vencimiento…».
  - Test «REQ-SUC-004: con cientos de relojes vencidos ya alertados…» (300 relojes más los 3 del suceso): tras la corrida todos quedan marcados sin tocar `cumplimiento_registrado_en` ni `descarte_registrado_en` (trigger `hora_de_carga_del_reloj`), y el `EXPLAIN (ANALYZE, FORMAT JSON)` de la misma consulta usa solo `relojes_de_24_horas_por_avisar` y lee 0 filas. Antes de medir corre `vacuum analyze`: un update que saca una fila de un índice parcial deja la entrada vieja hasta el vacuum (en producción, el autovacuum); sin él el plan leía las 303 entradas muertas.
  - Los tests existentes de `alertasDeRelojes.test.ts` y del módulo no cambiaron.
  - Resto conocido, sin efecto en las alertas: un reloj cuya marca borró una edición y que vence sin que la tarea corra en su ventana «por vencer» (o una edición concurrente con el sublote que lo marca) queda en el índice sin marca; son casos acotados a ediciones, no crecen con cada corrida.
- **Corrección tras la revisión (2026-12-16).** Un reloj podía perder la alerta de la hora 18:
  - `avisarSublote` marcaba `alertado_vencido_en` con solo exigir la alerta `vencido`. Si una edición confirmada entre la lectura del lote y el sublote llevaba `vence` al futuro, el reloj quedaba marcado (fuera del índice) sin haber avisado «por vencer». El update ahora exige además `r.vence < ahora` o una alerta `por_vencer` del reloj, la misma regla de `sincronizarRelojes`. Test «REQ-SUC-006: una edición que lleva al futuro el vencimiento entre la lectura del lote y su sublote…» (la edición entra por otra conexión tras la lectura del lote).
  - El backfill de la 0024 (todavía sin integrar) marcaba también los relojes con alerta `vencido` llevados a un vencimiento futuro sin «por vencer». Suma la misma condición (con `now()`). Test `src/db/migracion0024.test.ts` «REQ-SUC-006: el backfill no marca el reloj llevado a un vencimiento futuro…»: migra hasta la 0023, carga cuatro relojes (vencido alertado, futuro solo con vencido, futuro con las dos, vencido sin alerta) y migra completa.
