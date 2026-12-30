---
id: T1-646
titulo: API: prioridad alta: un cambio del modo degradado que no se pudo auditar queda en la cola
etapa: 1
modulo: apps/api
estado: hecha
depende: []
requisitos: [REQ-STC-002, REQ-PLA-003]
requiere_humano: true
---

## Objetivo

La API guarda en una cola los cambios del modo degradado hasta que quedan auditados. `esErrorPermanente` saca de la cola todo `ErrorDeDominio`. Con el tope de [T1-640](T1-640-auditoria-prioridad-alta-tope-general-de-espera-de-la-cabeza.md), una auditoría ocupada también lo es (503): el cambio quedaría solo en el log, sin su registro en la cadena que lee la CNRT. **Va antes de integrar T1-640.**

## Criterio de aceptación

Tests vistos en rojo antes.

- Un `ErrorDeDominio` de estado 500 o más es transitorio: el cambio queda en la cola y el intento siguiente lo audita una sola vez. Un 4xx sigue siendo permanente. El test simula el 503, porque el tope todavía no está.
- El arranque, que también audita, reintenta unas pocas veces ante ese error antes de terminar con código 1. **No arranca sin el registro.** Hoy espera; con el tope, reiniciar la API mientras otra instancia importa un anexo grande la haría fallar.
- Con varios cambios en la cola y la auditoría ocupada, se conserva el orden y no se pierde ninguno.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-STC-002 y REQ-PLA-003; contrato 7.7.2; técnico 9.1.4; [ADR 0019](../../docs/adr/0019-modo-degradado-del-stc-en-el-arranque.md)
- `apps/api/src/modoDegradado.ts`: `esErrorPermanente`, `auditarPendientes` e `iniciar`

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Se reprodujo con la cola real y la auditoría tomada por otra conexión.
- La encontró la revisión de la PR #641, 2026-12-30.
- **Hecha (2026-12-30).** En `apps/api/src/modoDegradado.ts`:
  - `esErrorPermanente`: un `ErrorDeDominio` de estado 500 o más es transitorio. Un 4xx, o uno sin estado (422), sigue siendo permanente.
  - `iniciar`: ante ese mismo error, cinco intentos en total, con 1 s de espera entre uno y otro. Pasados 15 s del primero no empieza ninguno más (`REINTENTOS_DEL_ARRANQUE`). Con los 2 s de T1-640 son 14 s. Si se acaban, lanza y el proceso sale con código 1 sin haber escuchado. Los demás errores (la base caída, un 4xx) terminan el arranque enseguida, como antes.
  - El tope no corta el intento en curso: cortarlo podría dejar un registro de un arranque que no ocurrió. Hasta que se integre T1-640, un intento con la auditoría tomada espera lo que haga falta, como hoy.
  - Ese tope no es para una conexión que no llega: su error no es de dominio y termina el arranque enseguida.
  - Cada reintento del arranque deja un aviso en el log con el resumen del error, sin su mensaje.
  - `cerrar` (2026-12-30, por la lectura independiente de la PR #652): si la auditoría contesta 503, el último intento se repite, con 250 ms de pausa, mientras quede tiempo de los 5 s de `TOPE_DE_CIERRE_MS`, que no cambian. Antes se rendía al primero: con los 2 s de T1-640, un despliegue normal alcanzaba para dejar el cambio solo en el log. Ningún registro empieza después del tope: ni otro intento si el que estaba en curso falla más tarde, ni el del cambio siguiente si termina bien. Si después del tope quedó auditada solo una parte de la cola, el log dice cuál quedó auditada y cuál no. El respaldo en el log sigue saliendo primero.
- **Lo que el cierre no reintenta, igual que antes:** un error que no es de dominio, como la base caída o una conexión que no llega. El cierre hace un solo intento, se rinde y deja la cola completa en el log. No se cambió: es otro caso, y hay un test existente que lo recorre (la base en solo lectura al cerrar).
- **No se tocó** `arranque.ts`, `servidor.ts` ni los archivos del log, ni ningún test existente.
- **Tests** (`modoDegradadoConAuditoriaOcupada.test.ts`): por la API de producción con `crm_app` y la cabeza tomada de verdad por otra conexión. El 503 de T1-640 lo simula `topeDeLaAuditoria.test-utils.ts` con `statement_timeout` sobre `tomar_cabeza()`. De los ocho primeros, seis fallaron antes del cambio. Los otros dos fijan lo que no cambia o el límite: el 4xx no se reintenta y el tope corta. El código 1 se prueba con el proceso real. Los seis del cierre fallaron todos antes de su cambio: la cabeza se libera a los 3 s, dos cambios en orden, la cabeza que no se libera nunca, el intento en curso que falla después del tope el reintento que termina bien después del tope y, con dos cambios, el primero que termina después del tope.
- **Al integrar T1-640,** `topeDeLaAuditoria.test-utils.ts` y `topeEnElProceso.test-utils.ts` se pueden borrar y usar el tope de verdad. No alcanza con borrarlos: el test «si la auditoría no se libera nunca» simula un tope de 1 s. Con los 2 s de verdad hay que subir su `topeDeCierreMs` (por ejemplo a 3000) y ajustar los tiempos que comprueba, sin bajar los tres intentos que cuenta.
- **Límite que queda:** no hay nada que reintente la cola por su cuenta. Se reintenta solo cuando llega un pedido de operación de STC o tráfico, o al cerrar la API. Si no llega ninguno, el cambio espera en la memoria y en el log hasta el cierre, aunque la auditoría ya esté libre.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** Cuando una línea deja de poder operar con el STC, o vuelve a poder, la API lo registra en la auditoría. Si la auditoría contestaba que estaba ocupada, ese cambio se descartaba y quedaba solo en el log. Ahora espera y se registra una sola vez, en el orden en que pasó. Al arrancar, si la auditoría está ocupada, la API prueba cinco veces, con 1 segundo entre una y otra, antes de rendirse. Pasados 15 segundos no empieza otro intento. Sin ese registro no arranca. Al cerrarse, si la auditoría está ocupada, vuelve a probar durante los 5 segundos que ya tenía para eso.
- **Por qué es sensible:** Es la constancia de desde cuándo una línea operó o no con un sistema habilitado (contrato 7.7.2), en el registro que no se puede alterar y que lee la CNRT (técnico 9.1.4).
- **Qué mirar:** ¿Está bien que la API no arranque si la auditoría sigue ocupada después de esos cinco intentos? Hoy importar un anexo de 700 filas la ocupa unos 6 segundos; uno mucho más grande podría pasar los 14. Lo acorta la T1-648. Mientras un cambio espera, está solo en la memoria y en el log, y se vuelve a intentar solo cuando llega un pedido de operación o al cerrar la API. Queda solo en el log si el servidor se corta de golpe, y también en un cierre ordenado si la auditoría sigue ocupada más de 5 segundos o si la base no contesta. ¿Alcanza con esos 5 segundos?
- **Si está mal:** Faltaría en la auditoría un período en que una línea estuvo cortada o volvió a operar, o aparecería repetido, y habría que reconstruirlo con el log. Si los reintentos fallan, reiniciar la API durante una importación grande la dejaría caída hasta que termine.
