---
id: T1-166
titulo: Exportación: el pedido congelado por estado en la base y cuatro ojos sin variantes del id
etapa: 1
modulo: modulos/exportacion
estado: hecha
depende: [T1-147]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Cerrar en la base lo que la revisión de la PR #184 (T1-147) encontró abierto en `exportacion.pedidos` (`modulos/exportacion/db/migraciones/0002-pedidos.sql`): el trigger `pedido_sin_retroceso` controla la transición pero no qué columnas puede escribir cada una, la regla de cuatro ojos se elude con variantes del mismo id y las fechas, la clave y la versión se pueden cargar fuera de su estado. La integra una persona: el pedido entrega todos los datos reservados de la concesión (técnico 9.2.6; cuatro ojos, `plan/decisiones.md`; ADR 0016).

## Criterio de aceptación

- Migración nueva `0003` del esquema `exportacion` (no se edita la `0002` ya integrada): `create or replace function exportacion.pedido_sin_retroceso()` con todo lo que hoy controla más lo de abajo, y los `check` nuevos con `add constraint`. Si hay filas que no cumplen un `check` nuevo, la migración falla con un mensaje claro (no las corrige sola).
- **Congelado por estado.** Cada transición escribe solo las columnas de su estado destino; las de los demás estados no cambian (técnico 9.2.6: el pedido es la constancia de la entrega; ADR 0016):
  - `pedido` → `aprobado` | `rechazado`: solo la resolución (`resuelto_por`, su empresa, `resuelto_en`, `motivo_de_resolucion`).
  - entrada en `en-curso` (y cada reintento): solo `en_curso_en` e `intentos`. Son las únicas que se reescriben en cada entrada: `intentos` pasa a `old.intentos + 1` (ni salta ni baja) y `en_curso_en` no puede ser anterior al valor previo.
  - `en-curso` → `listo`: solo `clave`, `version`, `vence_el`, `manifiesto` y `listo_en`, que hasta ahí son nulos.
  - → `fallido`: solo `motivo_de_falla` y `fallido_en`.
  - `listo` → `vencido`: solo `vencido_en`. `manifiesto`, `vence_el` y `listo_en` quedan como estaban.
  - Una vez fijadas, la resolución, `clave`, `version`, `vence_el`, `manifiesto`, `listo_en`, `motivo_de_falla`, `fallido_en` y `vencido_en` no vuelven a cambiar (hoy solo lo están la resolución, `clave` y `version`). `en_curso_en` e `intentos` son la excepción mientras el pedido puede reintentarse; desde `listo`, `rechazado` o `vencido` quedan congeladas también.
  - Test del reintento: dos entradas sucesivas en `en-curso` reescriben `en_curso_en` e `intentos` (1 → 2) y pasan; una que deja `intentos` igual o lo baja, o que retrasa `en_curso_en`, falla con 42501.
- **Cuatro ojos sin variantes del id.** El trigger compara `lower(btrim(resuelto_por))` con `lower(btrim(pedido_por))` (además del `is not null`), así `" Usuario:Ana"` no aprueba el pedido de `usuario:ana`. Y un `check` de formato en `pedido_por` y `resuelto_por`: sin espacios al borde (`= btrim(...)`), en minúsculas (`= lower(...)`) y solo los caracteres de un `sub` del verificador de `@crm/identidad` (los uuid de Keycloak y los ids de prueba como `usuario:ana`; la expresión exacta la fija la tarea y la documenta en el comentario de la migración). `validarCuatroOjos` de `src/dominio/pedido.ts` compara igual, con su test.
- **Fechas y archivo en su estado.** `check (resuelto_en >= pedido_en)`. `clave`, `version`, `vence_el`, `manifiesto` y `listo_en` son nulos mientras el pedido no llegó a `listo`: no se pueden fijar antes y quedar congeladas. Los `check` cubren solo `estado in ('pedido', 'aprobado', 'rechazado', 'en-curso')`, sin `fallido`: un `check` no ve de qué estado viene la fila, y uno sobre `estado = 'fallido'` rompería el `listo` → `fallido` de T1-149, que conserva `clave`, `version` y `manifiesto`. El nulo del `fallido` que viene de `aprobado` o `en-curso` lo exige el trigger (`old.estado <> 'listo'`).
- Tests de SQL directo como `crm_app` (`base.poolApp`), uno por caso, con REQ-PLA-011 en el título: `listo` → `vencido` que cambia `manifiesto`, `vence_el` o `listo_en` falla; `aprobado` → `en-curso` que carga `listo_en`, `fallido_en` o `vencido_en` falla; aprobar con `resuelto_por` igual a `pedido_por` con espacios o mayúsculas falla; un `insert` con `pedido_por` con espacios al borde o en mayúsculas falla; una resolución con `resuelto_en` anterior a `pedido_en` falla; cargar `clave` o `version` en `aprobado` o en `en-curso` falla; pasar de `en-curso` a `fallido` cargando `clave` falla; las transiciones válidas siguen pasando. Cada test espera el código SQLSTATE que corresponde y lo deja escrito: 42501 para lo que rechaza el trigger y 23514 (`check_violation`) para lo que rechaza un `check`. El `insert` con `pedido_por` con espacios al borde o en mayúsculas da 23514; aprobar con un `resuelto_por` que es variante de `pedido_por` da 42501, porque el trigger `before update` corre antes que los `check`. Que una variante del id en un `insert` dé 23514 y no 42501 es lo esperado (el caso de uso ya responde 403 antes de llegar a la base); no se cambia el `check` por un trigger para que dé 42501.
- Ningún test existente de `src/db/migraciones.test.ts` ni de `src/dominio/pedido.test.ts` se edita para que pase (CLAUDE.md: los tests no se aflojan). Si los ids de prueba no cumplen el formato, se ajusta la expresión, no el test.
- `docs/arquitectura.md`: el ejemplo de máquina de estados con cuatro ojos en la base dice que cada transición escribe solo las columnas de su estado.

## Fuentes

- Revisión de la PR #184 (T1-147), sesión de revisión del 2026-12-01: puntos 1 a 3 (medio, medio y bajo).
- Técnico 9.2.6; [ADR 0016](../../docs/adr/0016-pedido-de-exportacion-completa-paquete-y-contrato.md); [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); `plan/decisiones.md` (cuatro ojos).

## Notas

- Creada por T1-165 (2026-12-01). Va antes de T1-148 y T1-149, que dependen de ella: las tres tocan el mismo módulo y T1-149 vuelve a reemplazar `pedido_sin_retroceso` para sumar `listo` → `fallido`; así su migración (`0004`) parte de esta y no la pisa.
- Plan e implementación (2026-12-01, agente autónomo):
  1. Tests primero (rojos): 26 casos nuevos de SQL directo como `crm_app` en `src/db/migraciones.test.ts` (congelado por estado, reintento, cuatro ojos sin variantes, formato del `sub`, `resuelto_en >= pedido_en`, el `check` del archivo) y dos en `src/dominio/pedido.test.ts` (variantes del id en `validarCuatroOjos`). Ningún test existente se editó.
  2. Migración `db/migraciones/0003-pedido-congelado-por-estado.sql`: un bloque `do` que falla con mensaje claro (23514 y un hint) si hay filas que no cumplen los `check` nuevos; `add constraint` de `pedido_por_formato_de_sub`, `resuelto_por_formato_de_sub` (sin espacios al borde, minúsculas, `^[a-z0-9][a-z0-9._:@-]*$`, hasta 255: uuid de Keycloak, `f:<proveedor>:<usuario>` de usuarios federados e ids de prueba), `resuelto_despues_de_pedido` y `archivo_solo_desde_listo` (solo `pedido`, `aprobado`, `rechazado`, `en-curso`); `create or replace function exportacion.pedido_sin_retroceso()` con todo lo anterior más: el archivo se escribe solo en `en-curso` → `listo`, la falla solo al pasar a `fallido`, `vencido_en` solo al pasar a `vencido`, `en_curso_en` e `intentos` solo al entrar en `en-curso` y sin retroceder (42501), y cuatro ojos con `lower(btrim(...))`.
  3. `validarCuatroOjos` compara con `trim().toLowerCase()` (más estricto que `btrim`, nunca más laxo que la base).
  4. `docs/arquitectura.md` (línea nueva bajo el ejemplo de T1-147) y `SPEC.md` del módulo.
- Diferencia con el criterio, a revisar: el criterio pide 42501 para un reintento que «deja `intentos` igual». El test existente «un reintento suma un intento, y entrar en curso sin sumarlo falla» (T1-147) espera 23514 para ese caso y no se edita (CLAUDE.md). Quedó: bajar `intentos` o atrasar `en_curso_en` → 42501 (trigger, antes de la tabla de transiciones); dejarlo igual o saltarlo → 23514 (el chequeo de coherencia que ya estaba). El test nuevo de «deja igual» espera 23514 y lo dice en su título.
- «Cargar `clave` o `version` en `aprobado` o `en-curso`» por `update` da 42501 (el trigger corre antes que el `check`); el `check` `archivo_solo_desde_listo` queda de respaldo y su test verifica la definición en `pg_constraint`. El bloque `do` que rechaza filas que no cumplen no tiene test automático (haría falta migrar hasta la 0002, sembrar filas y luego la 0003, y `crearBaseDePrueba` migra todo junto).
- Revisión: la sesión no tenía herramienta de subagentes; se aplicaron los criterios de `revisor-codigo` y `revisor-seguridad` en la misma sesión, sin hallazgos críticos ni altos. Conviene que la persona que integra (la tarea es `requiere_humano`) mire el trigger completo.
- REQ-PLA-011 sigue `en-curso`: la exportación completa no está terminada (faltan T1-148, T1-149 y otras).
- Verificación: `pnpm verificar` en verde (lint, tipos, límites, trazabilidad, 378 archivos y 3648 tests). Sin pantallas: no aplica e2e.
- Punto 4 de la misma revisión (el título de la #184 dice «listo→fallido solo con archivo-no-disponible» y T1-147 lo prohíbe): no es de esta tarea. El trigger de T1-147 sigue rechazando `listo` → `fallido`; lo habilita, solo con ese motivo, la migración de T1-149 (ver sus criterios).
