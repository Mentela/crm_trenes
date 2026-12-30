---
id: T1-589
titulo: Datos de prueba: los tests de la carga no dependen de la medianoche argentina
etapa: 1
modulo: apps/datos-de-prueba
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

`src/cargarConRed.test.ts` («Seguimiento de sucesos», línea 884) falla si corre cerca de las 03:00 UTC, que es la medianoche argentina: el parte de la víspera se envía con la hora real y pasa de cumplido a cumplido tarde entre las dos cargas que compara. Corta el CI de PR que no lo tocan: pasó en la #585.

## Criterio de aceptación

- Primero se reproduce en rojo, con el reloj unos minutos antes de las 03:00 UTC y cruzándolas.
- Después las dos cargas comparan lo mismo a cualquier hora. No vale aceptar «cumplida» o «cumplida_tarde» indistintamente, ni saltear el test a esa hora.
- Se buscan los otros tests del paquete que supongan un solo día: `cargarConRed.test.ts` y `actaDeLaRed.test.ts` fijan `REFERENCIA` y vuelven a pedir la hora, y `seguimientoDeSucesos.ts` usa la hora real. La nota los lista, con lo que se hizo en cada uno.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- No hay regla del pliego: es la firmeza de un test. El envío que compara está en `apps/datos-de-prueba/src/seguimientoDeSucesos.ts`.

## Notas

- Prioridad media: hasta que esté, no se arranca el CI entre las 02:35 y las 03:00 UTC. No es sensible.
- Decidida por la sesión de revisión en la PR #585, 2026-12-29.
- **Reproducido en rojo** en `origin/desarrollo` (`f1e2d9b6`), con Node y un PostgreSQL propio con el reloj corrido: arrancando a las 02:58:41 UTC y cruzando las 03:00, falla solo «cortada mientras cierra, normaliza o avisa…», con `parte diario cumplida_tarde` donde esperaba `cumplida`. Es la misma falla del CI de la #585.
- **Causa:** el parte de la víspera vence a la medianoche argentina (SO-PE-001 V.1.12), y cada carga lo enviaba con su propia hora real. La regla está bien; lo que fallaba era comparar dos cargas de días distintos.
- **Arreglo:** `cargar`, `montarAplicacion`, `leerContexto`, `cargarRed`, `cargarCaso` y `admitirBase` aceptan un `reloj`, que llega a los módulos que ya lo admitían (todos menos peaje, que no lo usa). Por omisión es el real, y el comando `cargar` no tiene opción para cambiarlo: la carga de una persona no cambia.
- **El instante fijo va una hora adelante del real.** La base fecha sola algunos registros, y si el instante fijo quedara atrás, la carga se cortaría (la línea de base no se puede presentar antes de congelarse). Por eso «la referencia no puede ser futura» se compara con el reloj de la carga. Si el archivo tardara más de una hora, volvería a fallar así; hoy tarda unos tres minutos.
- **Los tests del paquete que suponían un solo día:**
  - `cargarConRed.test.ts`: todas las cargas, las personas y las fechas que pide usan un mismo instante fijo. Es el único que fallaba.
  - `actaDeLaRed.test.ts`: no se lo vio fallar, pero volvía a pedir la hora. Ahora usa un instante fijo, también en la red de la persona.
  - `seguimientoDeSucesos.ts`, `sucesos.ts`, `ambiente.ts`, `red.ts`, `contexto.ts` y `cargar.ts` pedían la hora real; ahora usan la del reloj recibido.
  - `cargar.test.ts`: queda igual. Carga sin toma de posesión, así que no hay partes, y los demás plazos por día tienen días de margen. Pasó cruzando la medianoche entre sus cargas.
  - `base.test.ts`, `loDeUnaPersona.test.ts`, `arranqueVacio.test.ts` y los demás: no dependen del día (fechas fijas, o duraciones).
- **Tests nuevos:** el parte enviado un minuto antes de la medianoche queda `cumplida`, y un minuto después, `cumplida_tarde`. Con hora fija, corren igual a cualquier hora.
- **Ningún assert se aflojó.** En `cargarConRed.test.ts` las fechas que se piden pasaron de `new Date()` a `REFERENCIA`; lo que se exige es lo mismo.
- **Probado con el reloj corrido**, en verde: los dos archivos arrancando a las 01:58:41, 02:58:41 y 02:59:40 UTC, `cargarConRed` a las 02:34:51 y `actaDeLaRed` a las 02:59:57.
- **Al integrarse** deja de hacer falta no arrancar el CI entre las 02:35 y las 03:00 UTC por este test.
