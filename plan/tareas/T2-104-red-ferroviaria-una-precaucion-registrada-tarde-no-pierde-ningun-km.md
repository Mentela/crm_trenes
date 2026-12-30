---
id: T2-104
titulo: Red ferroviaria: una precaución registrada tarde no pierde ningún km
etapa: 2
modulo: modulos/red-ferroviaria
estado: lista
depende: [T2-01]
requisitos: [REQ-RED-010]
requiere_humano: true
---

## Objetivo

[T2-01](T2-01-red-ferroviaria-velocidad-y-carga-vigentes.md) ubica cada precaución en la vía aunque después cambien los km. Quedan casos en que la precaución va a otro lugar o se pierde, y uno en que un subcontratista puede cambiar la velocidad de vía que no mantiene. Hoy no hacen daño: el suscriptor no está registrado y ninguna ruta cambia el largo de un tramo.

## Criterio de aceptación

Cada punto lleva su test, visto en rojo antes.

- **El worker atrasado no cambia el resultado.** La última versión de tramo que se guarda con la precaución es la última con `registrado_en` hasta `evento.ocurrido`, no la última al procesar. Caso: boletines publica 240-245 y, antes de que el worker lo procese, se registra un corrimiento de +1 km con fecha anterior. El test prueba los dos órdenes y tienen que dar lo mismo.
- **Un tramo mal cargado que se reemplaza no se lleva la precaución.** Caso: el tramo 1 en 10-20 está mal cargado y tiene una precaución en 12-14 del día 11. Se saca el 1; el 2 va en 10-20 desde el día 1 y se corre a 50-60 el día 5; el 4 va en 10-20 desde el día 8. Hoy da 12-14 y tiene que incluir 52-54. Ante la duda entre dos tramos que no se vieron, van los dos.
- **Una precaución de un solo km en la junta de dos tramos conserva los dos lados,** aunque la baja de uno se registre después con fecha anterior. El que no se puede ubicar va a `dudosos`; no se descarta.
- **Si una remedición cambia el largo de un tramo, el redondeo al metro no da ni quita de más:**
  - Un pedazo que queda en largo 0 nunca cuenta como mantenido. Caso: el tramo pasa de 3,350-22,028 a 3,350-22,128, con mantenimiento de 4 a 8. Hoy el subcontratista carga 90 km/h en 8,138-8,139 y entra; tiene que dar 403.
  - Quien mantiene el segmento entero puede corregirlo y ve lo que cargó su empresa. Caso: el tramo pasa de 3,350-22,028 a 3,350-21,962, con el segmento y el mantenimiento en 9,977-14,959. Hoy da 403.
  - Una precaución nunca desaparece, tampoco una de 1 m. Si el día es el mismo, salen los km tal cual.
- **Tests que faltan en lo que ya está.** Cada uno falla si se saca la regla: el orden de `salieron` en `piezasDe` (el tramo 1 en 10-20 vuelve como 2, se invierte, sale y vuelve como 4: 12-14 tiene que dar 16-18), el `.filter(esNueva)` y el candado de `incluir()`.
- El test con casos al azar incluye remediciones con otro largo y tramos reemplazados.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-010; técnico anexo III y 25.2.14.2; contrato 21.1 y 21.2
- `modulos/red-ferroviaria/src/dominio/numeraciones.ts` (`piezasDe`, `piezasDeUnosKm`), `modulos/red-ferroviaria/src/aplicacion/kmQueMantiene.ts` y `modulos/red-ferroviaria/src/aplicacion/precauciones.ts`

## Notas

- **Sensible, prioridad media.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- **No se habilita ninguna ruta que cambie el largo de un tramo hasta que esté.** Hoy lo impide `exigirMismoLargo` en las rutas; el caso de uso sí lo admite.
- **Va antes de [T2-98](T2-98-worker-registrar-el-suscriptor-de-precauciones-de-la-red.md),** que registra el suscriptor.
- Pedida por la sesión de revisión, 2026-12-30, por delegación, al dar el «apta» a la PR #625.
