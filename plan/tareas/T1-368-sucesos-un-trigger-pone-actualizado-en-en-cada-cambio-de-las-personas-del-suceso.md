---
id: T1-368
titulo: Sucesos: un trigger pone actualizado_en en cada cambio de las personas del suceso, así la verificación del alta propia no depende de cada vía de edición
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-327]
requisitos: [REQ-SUC-001]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #391 ([T1-327](T1-327-sucesos-aviso-nuevo-alta-sin-confirmar-ahora-con-nombre-reintento-tras-409-y-un-solo-anuncio.md), 4f7a119) por la sesión de revisión, 2026-12-21. Defensa en profundidad de la corrección de `personaIgual` (Ley 25.326, arts. 4, 5 y 9).

En la #391, `buscarAltaPropia` (`modulos/sucesos/src/aplicacion/sucesos.ts:795`, rama `tarea/T1-327`) compara el conductor y el jefe de tren con `personaIgual` (`sucesos.ts:771-781`):

- cuenta solo la fila de `sucesos.personas_del_suceso` insertada con el alta (`p.registrado_en = s.registrado_en`, línea 773);
- la compara solo si nadie la modificó después (`p.actualizado_en = p.registrado_en`, línea 776);
- si `actualizado_en` cambió, la persona queda fuera de la coincidencia (línea 774).

Así la verificación no confirma los datos reservados que cargó otro usuario después del alta. Pero la exclusión depende de que **cada** vía que edita la fila ponga `actualizado_en`. Hoy lo hace `guardarPersona` (`sucesos.ts:504-506`, `actualizado_en: now()`). Una vía nueva, un script de corrección o un `UPDATE` directo que cambie `nombre` o `legajo` sin tocar `actualizado_en` dejaría la fila «como la guardó el alta» con datos que el alta no mandó. Desde ahí, la verificación volvería a ser un oráculo de los datos reservados actuales. La tabla (`modulos/sucesos/db/migraciones/0002-suceso.sql:79-93`) tiene `actualizado_en timestamptz not null default now()` y ningún trigger que lo mantenga: los de la líneas 232-249 cubren borrado, `truncate`, `conservar_hasta` y `suceso_id`.

## Criterio de aceptación

- **Migración nueva del esquema `sucesos`**, la siguiente libre: hoy `0030-…` (la última es `0029-cumplimiento-a-validar.sql`, en `desarrollo` y en `origin/tarea/T1-327`; si al tomarla hay otra, el número siguiente). Suma un trigger `before update` `for each row` (y el `before insert` del punto siguiente) sobre `sucesos.personas_del_suceso` que pone `new.actualizado_en := now()` en cada `UPDATE`. Se usa `now()`, el instante de la transacción, como `guardarPersona` y como el `default` de `registrado_en`: un cambio dentro de la misma transacción del alta sigue siendo del alta, y uno posterior queda distinto de `registrado_en`. La cabecera cita la Ley 25.326 (arts. 4, 5 y 9), T1-327 y `personaIgual`.
- **El trigger manda sobre lo que trae el `UPDATE`.** Un `UPDATE` que pone `actualizado_en = registrado_en` a mano también queda con `now()`.
- **También cubre `INSERT`** (revisión de la #405). Un trigger `before insert` `for each row` sobre la misma tabla fuerza `new.actualizado_en := new.registrado_en`, así un `INSERT` no trae un `actualizado_en` propio. Ojo: eso solo no alcanza. El `INSERT` que burlaría la regla es uno posterior al alta con `registrado_en` y `actualizado_en` explícitos e iguales al `registrado_en` del suceso: `personaIgual` lo tomaría como la fila del alta. Por eso el mismo trigger pone antes `new.registrado_en := now()` (el instante de la transacción): la fila insertada con el alta sigue teniendo el `registrado_en` del suceso, y una insertada después nunca. Hoy `personas.ts` (`registrado_en: ahora`, `actualizado_en: ahora`, rama `tarea/T1-327`) pone los dos con el reloj de la app: el trigger los pisa con `now()`. Si un test fijaba esos valores, la PR lo explica y no lo afloja. Si la tarea prefiere rechazar el `INSERT` con un `registrado_en` distinto de `now()` en vez de pisarlo, lo explica en la PR.
- **Test nuevo** con `REQ-SUC-001` en el título, contra PostgreSQL real, en `modulos/sucesos/src/http/altaPropia.test.ts` (el archivo de la #391) o uno nuevo del módulo:
  - se registra un alta con conductor;
  - un `UPDATE` directo de `nombre` o de `legajo` sobre su fila de `personas_del_suceso`, que no toca `actualizado_en`, deja `actualizado_en` distinto de `registrado_en`;
  - la verificación del alta propia (`POST /sucesos/altas-propias/verificacion`) con el nombre viejo, con el nuevo y con uno cualquiera responde lo mismo: la persona queda fuera de la coincidencia, como en el test «REQ-SUC-001: si otro usuario corrige el conductor después del alta, su nombre nuevo no confirma nada que no confirme el del alta (Ley 25.326)» (`altaPropia.test.ts:183`), que pasa por el `PATCH`;
  - un `UPDATE` que fuerza `actualizado_en = registrado_en` tampoco devuelve la persona a la coincidencia.
  - un `INSERT` directo de un conductor, en una transacción posterior al alta, con `registrado_en` y `actualizado_en` explícitos e iguales al `registrado_en` del suceso, queda con `actualizado_en = registrado_en = now()` de su transacción y no entra en la coincidencia: la verificación con su nombre responde lo mismo que con uno cualquiera;
  - un `INSERT` con `actualizado_en` distinto de `registrado_en` queda con los dos iguales.
- **El alta y su persona comparten el `now()` de la transacción** (revisión de la #405, 2026-12-21). El `registrado_en` del suceso lo pone la base (`default now()`, `0002-suceso.sql:66`) y el trigger fuerza `now()` en la persona, así que en el alta los dos son el mismo instante de la transacción aunque el reloj de la app o uno inyectado (`ahoraDe(deps)`) diga otra cosa. La PR comprueba que el alta no fija `registrado_en` del suceso con el reloj de la app; si lo fijara, lo alinea a `now()` (o el trigger copia el `registrado_en` del suceso cuando la persona se inserta en la misma transacción, la opción que se pueda probar). Test `REQ-SUC-001` con un reloj inyectado distinto de `now()` (por ejemplo, una hora antes): el reintento legítimo con el mismo cuerpo, personas incluidas, igual encuentra el alta.
- Ningún test existente cambia de título ni de asserts. En particular siguen igual los de `altaPropia.test.ts` (líneas 183 y 207 en la #391) y los del `PATCH` de personas. Si alguno fijaba un `actualizado_en` que el trigger ahora pisa, la PR lo explica y no lo afloja.
- `modulos/sucesos/SPEC.md`, en la verificación del alta propia, dice que la base mantiene `actualizado_en` en cada cambio de `personas_del_suceso`. También dice que por eso cualquier `UPDATE` posterior al alta, incluso uno de conservación o de depuración, deja la persona fuera de la coincidencia (lo conservador). Dice también que el trigger cubre el `INSERT` (fuerza `registrado_en` y `actualizado_en`), y que una carga o migración con `registrado_en` histórico lo pierde: esa carga deshabilita el trigger en su propia transacción o queda fuera de alcance de esta tarea, y se anota en Notas.
- `pnpm verificar` en verde.

## Fuentes

- Revisión de la PR #391 (T1-327, 4f7a119) por la sesión de revisión, 2026-12-21.
- `personaIgual` y `buscarAltaPropia` en `modulos/sucesos/src/aplicacion/sucesos.ts:771-858` (rama `tarea/T1-327`); `guardarPersona`, líneas 495-522.
- Ley 25.326, arts. 4, 5 y 9; contrato 24.3.1; REQ-SUC-001; `plan/decisiones.md`, fila del 2026-12-18 «Verificación del alta propia que no se pudo confirmar».

## Notas

- Creada el 2026-12-21 por [T1-370](T1-370-plan-seguimientos-de-la-391-la-402-y-la-404.md).
- **No se toma antes de integrar la #391**: `personaIgual`, `buscarAltaPropia` y `altaPropia.test.ts` solo existen en su rama.
- **Humana:** toca cómo se protegen datos personales reservados (Ley 25.326).
- **`INSERT` cubierto:** pedido de la revisión de la #405 por la sesión de revisión, 2026-12-21, por delegación. Pidió que `before insert` fuerce `actualizado_en = registrado_en`. Se suma `registrado_en := now()` porque sin él un `INSERT` posterior con los dos valores iguales al del alta seguiría pasando por fila del alta.
- Si al tomarla los nombres son otros en `desarrollo`, valen los que haya.
