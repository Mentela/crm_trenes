---
id: T1-658
titulo: API: la cola del modo degradado se reintenta sola
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-646]
requisitos: [REQ-STC-002, REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Si la auditoría está ocupada cuando una línea deja de poder operar, o vuelve a poder, el cambio espera en la cola ([T1-646](T1-646-api-prioridad-alta-un-cambio-del-modo-degradado-sin-auditar-queda-en-la-cola.md)). Se reintenta solo cuando llega un pedido de operación, o al cerrar la API. Si no llega ninguno, queda en la memoria y en el log aunque la auditoría ya esté libre.

## Criterio de aceptación

Tests vistos en rojo antes, con la auditoría tomada por otra conexión.

- Mientras la cola tenga algo, se reintenta cada tanto sin que llegue ningún pedido. Con la cola vacía no hay ningún temporizador.
- Hay un solo temporizador y un solo intento en curso a la vez, también si llega un pedido en ese momento. Cada cambio se audita una vez y en orden.
- El temporizador no mantiene vivo el proceso y se corta al cerrar: después del tope del cierre no empieza ningún registro.
- Un error que se repite no llena el log.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.7.2; técnico 9.1.4; ADR 0019
- `apps/api/src/modoDegradado.ts`

## Notas

- **Sensible, prioridad media.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Se toma después de las de prioridad alta: hoy no se pierde nada, porque el cambio también está en el log.
- Pedida por la sesión de revisión al leer la PR #652, 2026-12-30.

### Lo hecho (2026-12-31)

En `apps/api/src/modoDegradado.ts`:

- **El temporizador.** Al terminar un intento, si la cola tiene algo, se programa otro. Hay uno solo, con `unref()`. Cuando empieza un intento, de quien sea, se corta; con la cola vacía no se pone ninguno. El intento usa el mismo camino que un pedido de operación, que ya garantizaba uno a la vez y en orden. El registro lleva la hora del cambio, no la del reintento.
- **Cada 10 s, contados desde que termina el intento anterior** (`REINTENTO_DE_LA_COLA_MS`). Cada intento espera la auditoría hasta 2 s con una de las diez conexiones de la API: así la ocupa a lo sumo 2 de cada 12 s. Las cargas que hoy ocupan la auditoría duran unos 6 o 7 s, así que casi siempre alcanza con uno o dos. No hay configuración nueva. `iniciarApi` suma la opción `reintentoDeLaColaMs` para los tests, como ya tenía `topeDeCierreMs`.
- **El cierre** corta el temporizador antes que nada, y desde ahí no se programa otro. Un intento que ya estaba en curso sigue las reglas de T1-646: no se corta, y después del tope no empieza ningún registro.
- **El log.** Si falla un intento del temporizador, la cola completa se escribe solo si el error es distinto de los que ya se escribieron o si hay un cambio que todavía no está completo en el log. Cuando la cola se vacía después de una falla, una línea de nivel info lo dice, con cuántos intentos fallaron y cuántos cambios se auditaron. Los intentos de un pedido y los del cierre siguen escribiendo cada falla, como antes. El ADR 0019 (§3) dice «en cada fallo, la cola entera»: se conserva lo que busca, que ningún cambio falte en el log, pero no se repite cada 10 s.
- **Ningún rechazo sin atender.** El intento en segundo plano no rechaza nunca, tampoco si falla el log mientras escribe el error. Antes, ese caso podía cerrar la API.
- **Los pedidos** esperan lo mismo que antes. Sin cambio nuevo, nada. Con un cambio nuevo que encuentra un intento en curso, esperan ese intento, como ya pasaba con el que lanzaba otro pedido.

**Límites que quedan:** la cola sigue en la memoria; si el proceso se corta de golpe, el cambio queda solo en el log. Y un intento que la base no contesta nunca no tiene tope propio: mientras no termine, no empieza otro, igual que antes.

**Si la conexión se corta justo en el COMMIT**, la base pudo haber guardado el registro aunque la API reciba un error, y el reintento lo auditaría otra vez. Ya pasaba antes con el pedido siguiente o el cierre, y no se reprodujo: sale de leer el código. El repetido se reconoce porque lleva el mismo `evaluadoEn` y las mismas líneas: el cambio que se está auditando es el primero de la cola, y ese no se modifica ni se fusiona con otro. Cambian solo la secuencia, la hora del registro y la huella.

**Esta PR no entra antes que la nota del ADR 0019, §3.** Cambia cuándo se escribe la cola en el log, y el ADR dice «en cada fallo». Esa nota va en otra PR, que integra Lorenzo.

**Tests** (`apps/api/src/modoDegradadoReintentoSolo.test.ts`, los 8 primeros): dos por la ruta, con la API de producción, y seis con el modo solo; todos con `crm_app`. En seis la auditoría la toma de verdad otra conexión, con el tope real de 2 s y no el simulado; donde hace falta contar muchos intentos, la base pasa a solo lectura, que falla enseguida. Los ocho fallaron antes del cambio porque no empezaba ningún intento. Después se probó romper el código: sin `unref()`, sin el corte del cierre y sin la comprobación de los cambios que faltan en el log, falla al menos un test por cada una. **Ningún test existente cambió.**

**Verificación** (Node 24, dos procesos): 17 archivos de `apps/api` en verde, 300 tests: los del modo degradado, la auditoría ocupada, el cierre, las señales, la composición, el arranque y los del log. Una corrida anterior se cortó porque se reinició la base, y se repitió entera. También lint, límites, trazabilidad y los tipos de `apps/api`. `apps/worker` no usa este código. La corrida completa de `pnpm verificar` queda para el CI.

### Ajustes de la revisión de la PR #692 (2026-12-31)

- **Cómo se reconoce un error que ya está en el log** (`claveDeLaFalla`): además de la clase y el código, mira el lugar donde falló y la clase y el código de la causa. Antes, dos errores sin código se confundían: con la cola fallando porque el pool no daba conexión, «auditoria.cabeza está vacía» no se escribía. La clave queda en la memoria. No va al log ni lleva el mensaje, que podría traer datos.
- **Cuatro tests más.** Dos en `modoDegradadoReintentoSolo.test.ts`, con `crm_app` y la base de verdad:
  - los dos errores de clase `Error` del ejemplo se escriben los dos, una vez cada uno aunque se repitan, sin la clave ni el mensaje;
  - después de resolverse, el mismo error vuelve a escribirse en un intento del temporizador, y el segundo aviso de «se resolvió» cuenta solo el segundo corte.

  Los otros dos, en `modoDegradadoClaveDeLaFalla.test.ts`, cuidan qué cambia la clave y qué no.
- **En rojo antes:** los de los dos errores y el de qué cambia la clave, con la clave anterior. El del segundo corte, sacando la línea que reinicia la racha, y también dejando que reinicie solo los errores y no los contadores. Los de que no varíe entre intentos, con una clave que cambia cada vez, y el de que no salga en el log, escribiéndola.
- **Ningún assert existente cambió.**
- **Verificación** (Node 24, dos procesos): los tests `modoDegradado*` y `arranque*` de `apps/api`, lint, límites, trazabilidad y los tipos de `apps/api`.

No se hizo lo de [T1-659](T1-659-api-los-tests-del-modo-degradado-usan-el-tope-de-verdad-de-la-auditoria.md).

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** Cuando una línea deja de poder operar con el STC, o vuelve a poder, la API lo registra en la auditoría. Si la auditoría estaba ocupada, ese cambio esperaba hasta que alguien pidiera algo de tráfico o STC, o hasta cerrar la API. Ahora la API lo vuelve a intentar sola cada 10 segundos hasta que queda registrado.
- **Por qué es sensible:** Es la constancia de desde cuándo una línea operó o no con un sistema habilitado (contrato 7.7.2), en el registro que no se puede alterar y que lee la CNRT (técnico 9.1.4).
- **Qué mirar:** El registro dice cuándo cambió la línea, no cuándo se pudo anotar: entre una cosa y otra pueden pasar varios segundos, o más si la auditoría no contesta. Si el mismo error se repite en esos reintentos, el log lo escribe al empezar y avisa cuando se resuelve, en lugar de escribirlo cada vez. ¿Alcanza así? El cambio que espera sigue solo en la memoria y en el log: si el servidor se corta de golpe, queda solo en el log, igual que antes.
- **Si está mal:** Podría faltar en la auditoría un período en que una línea estuvo cortada o volvió a operar, o aparecer repetido, y habría que reconstruirlo con el log. Para volver atrás se quita `programarElReintento` de `apps/api/src/modoDegradado.ts` y todo queda como antes: el cambio espera al próximo pedido o al cierre. No cambia ningún dato guardado.
