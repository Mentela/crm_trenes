---
id: T1-409
titulo: Worker: pasa el tope de tamaño de archivo a la conciliación de los PDF del acta
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-400]
requisitos: []
requiere_humano: true
---

## Objetivo

Desde [T1-218](T1-218-worker-registrar-la-conciliacion-de-los-pdf-huerfanos-del-acta-del-inventario-inicial.md) el worker no arranca si `ARCHIVOS_TAMANO_MAXIMO_MB` no es 50, porque la conciliación de los PDF del acta comparaba contra 50 MiB fijos. Con [T1-400](T1-400-bienes-prioridad-alta-la-conciliacion-de-los-pdf-del-acta-no-marca-nada-si-el-almacen-no-es-el-correcto.md) esa función recibe el tope: el worker se lo pasa y deja de exigir ese valor.

## Criterio de aceptación

- El worker pasa a `crearTareaDeConciliarPdfsDelActa` el `tamanoMaximoDeArchivo` que sale de `ARCHIVOS_TAMANO_MAXIMO_MB`, la misma variable que lee la API.
- El worker arranca con un valor distinto de 50, y un test comprueba que ese valor llega a la conciliación. El test que hoy exige el rechazo de 20 y 51 cambia por éste, y la PR lo explica.
- `pnpm verificar` en verde.

## Notas

- **Sensible:** toca los PDF del Acta de TdP (contrato 5.4.2).
- Seguimiento de la PR #428.

### Qué se hizo

- `src/composicion.ts` suma a los puertos `tamanoMaximoDeArchivo`, con `configuracion.archivos.tamanoMaximo` (la misma lectura de `ARCHIVOS_TAMANO_MAXIMO_MB` que hace la API), y `src/registro.ts` se lo pasa a `crearTareaDeConciliarPdfsDelActa`.
- `src/configuracionDeLosModulos.ts` ya no exige 50. Sigue rechazando lo que no es un entero positivo, y ahora también un entero tan grande que en bytes deja de ser exacto: la tarea de bienes lo rechazaría al componer, con un error que no nombra la variable.

### Test que cambió

| Test | Exigía | Exige ahora |
| --- | --- | --- |
| `configuracionDeLosModulos.test.ts`, «REQ-BIE-006: con un tamaño máximo de archivo de 20 y 51 MB no arranca, y dice por qué» | Que 20 y 51 se rechazaran con «por ahora tiene que ser 50», y que 50 se aceptara | Que 20, 50 y 51 se acepten y que el tope leído sea ese valor en bytes. Lo pide la tarea: el rechazo era provisorio, hasta que bienes recibiera el tope (T1-400) |

Los demás asserts que ya estaban no cambiaron. Tests nuevos, todos de REQ-BIE-006:

- `conciliarPdfsDelActa.test.ts`: con el worker real, en modo producción y como `crm_worker`, y la variable en 1 y en 51, un PDF que mide justo el tope queda `huerfana` y uno con un byte más queda `huella-distinta`, con la alerta por el tamaño.
- `configuracionDeLosModulos.test.ts`: `0`, `-1`, `1.5`, `50MB`, `cincuenta` y un número demasiado grande se rechazan nombrando solo esa variable; sin la variable, el tope es de 50 MB.
- `principal.test.ts`: el proceso arranca con 51 y sale con 1 si el valor es 0.

Los que cubren el cambio se vieron en rojo. Quitado el control pero sin pasar el valor, los dos de la conciliación fallaron por el estado: con 1, el PDF que se pasaba quedaba `huerfana`; con 51, el válido quedaba `huella-distinta`.

### Lo que queda sin cubrir

- **Nada comprueba que la API y el worker tengan el mismo valor.** Antes el worker solo admitía 50 y el riesgo era que la API tuviera otro; ahora puede estar mal cualquiera de los dos.
- **Bajar el valor con cargas cortadas sin conciliar** también marca mal: un PDF que se aceptó con el tope anterior y supera el nuevo queda `huella-distinta`, que es final. Se resolvería en `modulos/bienes`, si la conciliación no usara un tope menor que el tamaño registrado en la intención. Es otro módulo: hace falta una tarea.
- `modulos/bienes/SPEC.md` («Errores de una intención») todavía dice que `apps/worker` no pasa el tope. También es de otro módulo.

### Verificación

- `apps/worker`: 225 tests en verde. Los 94 de tres archivos de `src/exportacion` piden MinIO, que acá no se puede levantar, y quedan para el CI. Lint, tipos, límites y trazabilidad, en verde. La corrida completa de `pnpm verificar` queda para el CI.
- El diff lo revisó el mismo agente que lo escribió, porque la sesión no podía lanzar subagentes. Falta una revisión independiente.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** alta
- **Qué cambió:** el worker revisa los PDF del acta del inventario inicial y de sus comunicaciones con el tamaño máximo de archivo configurado (`ARCHIVOS_TAMANO_MAXIMO_MB`), y ya no se niega a arrancar si no es de 50 MB. Un valor inválido se sigue rechazando. En `apps/worker/src/configuracionDeLosModulos.test.ts` cambió un test: exigía que con 20 y con 51 MB el worker no arrancara, y ahora exige que lea ese valor como tope.
- **Por qué es sensible:** un PDF más grande que el tope queda anotado como distinto del que se registró, con una alerta de posible manipulación. Esa anotación es definitiva y queda en la auditoría encadenada, sobre documentos del acta de toma de posesión (contrato 5.4.2).
- **Qué mirar:** en producción, ¿el worker y la API tienen el mismo valor en `ARCHIVOS_TAMANO_MAXIMO_MB`? El sistema no lo comprueba.
- **Si está mal:** con un valor menor en el worker, o si se baja en los dos con cargas cortadas sin revisar, un PDF legítimo cuya carga se cortó queda anotado para siempre como distinto, con una alerta falsa. No se borra ningún archivo ni cambia ningún acta. Se evita poniendo en el worker el valor de la API; lo ya anotado no se corrige.
