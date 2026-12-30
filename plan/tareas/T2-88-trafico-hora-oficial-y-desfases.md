---
id: T2-88
titulo: Tráfico: hora oficial, marca de desfase y listado diario de fuentes
etapa: 2
modulo: modulos/trafico
estado: hecha
depende: [T2-05]
requisitos: [REQ-TRA-036]
requiere_humano: false
---

## Objetivo

Saber qué fuentes mandan la hora corrida: la marca cuando un dato externo difiere en más de 30 segundos y el listado por día.

## Criterio de aceptación

- Un dato externo cuya hora difiere en más de 30 segundos de la de recepción queda marcado con la diferencia; se guardan las dos horas y no se rechaza (test REQ-TRA-036).
- El listado de fuentes con desfase sale por día, en la hora oficial argentina, sin inventar el dato del STC mientras su contrato no esté (test REQ-TRA-036).
- Lo que [T2-05](T2-05-trafico-circulaciones-y-toma-de-posesion.md) ya guardó también queda marcado, sin editar su migración (test).
- Pasa REQ-TRA-036 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma. Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea`, con índice; las de registros rechazan el DELETE. Migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance`, y las rutas por id llaman `exigir` antes de leer o escribir. Tests por ruta, atendidos con `crm_app`, vistos en rojo antes, con un usuario de otra empresa que no ve nada y recibe 404. `pnpm verificar` en verde.
- **Un tren se programa una sola vez:** 409 si ya hay otro sin cancelar con la misma línea, ramal, número, operador y salida, mirado con el candado por línea tomado. Un espacio al principio o al final del número no lo hace otro tren. Test por ruta, también con dos pedidos a la vez.
- **`despuesDe` no revela trenes ajenos:** en el listado de circulaciones, con el id de un tren ajeno contesta lo mismo que con uno que no existe; la subconsulta aplica el mismo alcance que el listado (test por ruta).
- **La base rechaza «con AUV», «en marcha» y «cerrada» con fuente `operador`** (test).
- La marca deja ver el caso del primer paso informado con la hora corrida, que es el que decide de quién es el tren: `primerHecho` de [T2-05](T2-05-trafico-circulaciones-y-toma-de-posesion.md) (test).

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 9.2

## Notas

- Pedida por la sesión de revisión, 2026-12-30, por delegación, al partir [T2-05](T2-05-trafico-circulaciones-y-toma-de-posesion.md).
- **Tres pedidos sumados por la sesión de revisión al revisar la PR #633, 2026-12-30:** el tren una sola vez, `despuesDe` con un tren ajeno y el test de la base. La marca en `primerHecho` viene de la nota de T2-05. No se corrigen horas ni se toca el 409 de la hora de la toma: son T2-101 y T2-102.
- **Hecha (2026-12-30, corrida autónoma).** Migración `0006-desfases-y-tren-unico.sql`, reglas en `src/dominio/desfases.ts`, lectura en `src/aplicacion/desfases.ts`, ruta `GET /trafico/circulaciones/desfases`. No hay eventos ni tablas nuevos.
  - La marca es `desfaseSegundos`: hora de origen menos hora de recepción, si pasa de 30 segundos. La calcula la base en una columna generada, así lo guardado por T2-05 queda marcado sin tocarlo. Sale en cada paso, en `primerHecho` y en la auditoría de cada transición.
  - El listado va por día argentino de recepción, línea y fuente, y cada operador es una fuente. `sinDatos` nombra, por línea (`{ linea, fuente }`), las fuentes de las que no llegó nada: ahí queda el STC hasta que tenga contrato, sin darlo por en hora.
  - `GET /trafico/circulaciones?primerHechoConDesfase=true` lista los trenes cuyo primer paso tiene la marca.
- **Decisiones tomadas, por lo conservador** («Interpretación: validar con el asesor» en la primera):
  - La carga manual del CCT también se marca. T2-05 dejó afuera solo la programación, y su primer paso también decide de quién es el tren. Como el CCT carga lo que ya pasó, casi siempre va a quedar marcada: el listado separa por fuente, y cuenta aparte lo adelantado, que un aviso tardío no explica.
  - El mismo tren da 409 también si el otro ya arribó o cerró: solo se puede repetir si se canceló.
  - El 409 lo da el caso de uso con el candado, no una restricción de la base: la cancelación está en otra tabla. Quien escriba circulaciones por otro camino tiene que tomar ese candado.
  - El número distingue mayúsculas y los espacios de adentro: «5012a» y «5012A» son dos trenes.
- **Para T2-12:** la marca no está en el evento `trafico.circulacion.transicion`, que lleva las dos horas al segundo. El listado lee `transiciones_de_circulacion`: los informes de posición se suman en su propia tabla.
- **Para T2-89:** las rutas con el puerto son 19: entra `GET /trafico/circulaciones/desfases`, dentro de la colección que ya había y con su recurso, `trafico.circulacion`. No suma una colección.
- **Tres arreglos pedidos por la sesión de revisión sobre la PR #637, 2026-12-30:**
  - `sinDatos` se calculaba solo por fuente: una que informó en una línea dejaba de figurar sin datos en todas. Ahora va por línea, para las del alcance del usuario o la pedida. Las líneas salen de su permiso y no de los datos, así que lo que informan otros no cambia su lista.
  - La fila `operador` es por todos los que el usuario ve juntos: no dice que alguno debía informar ni nombra a ninguno. Está en `SPEC.md`.
  - El 409 `circulacion-ya-programada` sugiere cancelar el otro tren solo si `TRANSICIONES` lo permite desde su estado. Si no, dice que ya salió y que se revise la salida o el número.
  - `GET /trafico/pedidos-de-toma-de-posesion` (T2-87) contestaba distinto con `despuesDe` de un pedido ajeno que con uno que no existe. La subconsulta aplica ahora el mismo alcance que el listado.
- **Asserts existentes que cambiaron:**
  - `src/http/circulaciones.test.ts`, el test del primer paso con la hora corrida: `primerHecho` exigía cuatro campos y ahora exige además `desfaseSegundos: -31536000`.
  - `src/http/plugin.test.ts`: las rutas de las circulaciones eran cinco y ahora son seis; el total era 18 y ahora es 19.
  - Sin contar los de esta misma PR: los cinco que exigían `sinDatos` como lista de fuentes (`["stc"]`) exigen ahora la lista de `{ linea, fuente }`, por cada línea del alcance o la pedida, y un título lo aclara. Son asserts que agregó esta tarea y no están en `desarrollo`.
  - Sin cambiar qué exigen: en `src/http/circulaciones.test.ts` la función que programa trenes les da un número distinto a cada uno, porque repetirlo ahora da 409. `src/db/circulaciones.test.ts` migra en dos pasos, para tener filas anteriores a la 0006.
- **Verificación, con Node 24:** lint, tipos (tráfico, API y worker), límites y trazabilidad en verde; `modulos/trafico`, `apps/api` y `apps/worker` en verde (1121 tests, 224 de tráfico), los dos últimos sin tocarlos, con `desarrollo` unida. Los tests por ruta se vieron en rojo antes. El de la base con fuente `operador` no podía estarlo, porque la restricción ya existía: se la aflojó un momento y falló. Además se rompieron a propósito, de a una, el candado al programar, el alcance de `despuesDe`, el número con espacios ya guardado, el fin del día y la cuenta de primeros pasos, y cada una hizo fallar su test. Los tests de los tres arreglos también se vieron en rojo antes; después se sacó el alcance de las líneas de `sinDatos` y, aparte, el de la consulta, y falló su test. La corrida completa queda para el CI. `/delta4c-dev:revision` no se pudo correr: no estaba disponible en esta sesión.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** media
- **Qué cambió:** Cada dato que llega de afuera con una hora que difiere en más de 30 segundos de la hora en que se recibió queda marcado con la diferencia, también lo ya guardado. Hay un listado por día de las fuentes que mandaron horas así, y se pueden pedir los trenes cuyo primer paso tiene la marca, que es el que decide si el tren es propio o de BCyL. Una fuente de la que no llegó nada en una línea figura «sin datos» en esa línea, no «en hora». Además, el mismo tren ya no se puede programar dos veces, y el aviso solo propone cancelar el otro si todavía no salió. El listado de trenes y el de horas de toma de posesión ya no dejan saber si existe uno ajeno. Todavía no se usa: las rutas se conectan en otra tarea. Cambiaron tres valores en tests existentes, por el campo y la ruta nuevos.
- **Por qué es sensible:** La hora del primer paso decide de quién es cada tren (contrato 5.5.2), y esta marca es la única señal de que puede estar mal. No corrige nada.
- **Qué mirar:** Lo que el centro de control carga a mano después de ocurrido queda marcado casi siempre, aunque la hora esté bien. ¿Conviene así, o la carga manual no debería contar? ¿Está bien que un tren ya cerrado tampoco se pueda programar de nuevo con la misma salida? «Sin datos» de los operadores quiere decir que no informó ninguno, no que alguno debía hacerlo: ¿alcanza así? Interpretación: validar con el asesor.
- **Si está mal:** La marca se calcula de las dos horas guardadas: se cambia la cuenta con una migración, sin perder ni corregir datos. Un tren rechazado por repetido no se guardó: se vuelve a programar.
