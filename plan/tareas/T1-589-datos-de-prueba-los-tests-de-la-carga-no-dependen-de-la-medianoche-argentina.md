---
id: T1-589
titulo: Datos de prueba: los tests de la carga no dependen de la medianoche argentina
etapa: 1
modulo: apps/datos-de-prueba
estado: lista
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
