---
id: T1-544
titulo: Worker: el test del tope de tamaño de los PDF del acta usa un archivo distinto del registrado
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-409, T1-532]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

El test «ese es el tope con que la conciliación mira cada PDF» (`apps/worker/src/conciliarPdfsDelActa.test.ts`, [T1-409](T1-409-worker-pasa-el-tope-de-tamano-a-la-conciliacion-de-los-pdf-del-acta.md)) registra un PDF de un byte más que el tope, lo deja intacto en el almacén y exige que quede `huella-distinta`. Esa es la marca falsa que corrige [T1-533](T1-533-bienes-bajar-el-tope-de-tamano-no-marca-como-distinto-un-pdf-del-acta.md): no hay código que cumpla las dos cosas. Se cambia la preparación del test, no lo que exige.

## Criterio de aceptación

- En ese test, la carga se registra con un PDF más chico y en su clave queda el archivo de tope + 1 bytes. **Los asserts quedan iguales, letra por letra,** y siguen los dos casos (1 y 51 MB).
- **En el mismo commit, un test nuevo** con 1 y 51 MB y dos cargas registradas con un PDF chico. Una tiene en su clave un archivo del tamaño exacto del tope: se lee y queda `huella-distinta` por la huella, con la recalculada en la auditoría y sin `tamano-distinto`. La otra tiene uno de tope + 1: queda `tamano-distinto`, sin bajarlo.
- El test nuevo se ve en rojo, en los dos casos, si el worker no le pasa el tope a la conciliación, con el código de `desarrollo` y con el de la PR #554. La nota lleva las dos salidas.
- Se corrigen los comentarios de `registro.ts`, `configuracionDeLosModulos.ts` y ese test que dicen que con otro tope un PDF válido queda marcado como distinto, sin adelantar lo que recién vale con T1-533.
- La nota y la sección «Para la revisión final» dicen qué preparaba el test, qué prepara ahora y por qué. No cambia código de producto. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2; REQ-BIE-006.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 11 (Asserts cambiados en tests existentes).
- **Va antes que la PR #554 (T1-533),** que sin esto deja el CI en rojo, y después de la PR #551 (T1-532).
- Sin el test nuevo, con T1-533 el caso de 51 MB dejaría de detectar que el worker no pase el tope. Con un solo archivo del tamaño del tope tampoco alcanza: en el caso de 1 MB se lee igual con el tope de 50 MB por omisión.
- Decidida por la sesión de revisión, 2026-12-28: no afloja el test, porque sigue pidiendo que el worker use el tope configurado.

### Qué se hizo (2026-12-28)

- **Qué preparaba el test y qué prepara ahora.** «REQ-BIE-006: con ARCHIVOS_TAMANO_MAXIMO_MB en %i, ese es el tope con que la conciliación mira cada PDF» (`apps/worker/src/conciliarPdfsDelActa.test.ts`, casos 1 y 51):

  | | Carga `excedido` | En su clave del almacén |
  | --- | --- | --- |
  | Antes | registrada con un PDF de tope + 1 bytes | ese mismo PDF, intacto |
  | Ahora | registrada con un PDF más chico | un archivo de tope + 1 bytes, distinto del registrado |

- **Por qué.** Antes exigía `huella-distinta` para un PDF legítimo, igual al registrado: es la marca falsa que corrige T1-533. Ahora la exige para un archivo que no es el que se cargó. **Los asserts, el título y los dos casos no cambiaron.** Tampoco la otra carga, `valido`.
- **Test nuevo,** en el mismo commit: «REQ-BIE-006: con ARCHIVOS_TAMANO_MAXIMO_MB en %i, la conciliación baja un archivo distinto del registrado que mide justo el tope y no baja uno de un byte más», con 1 y 51. Las dos cargas se registran con un PDF chico. La del archivo que mide justo el tope queda `huella-distinta` con la huella recalculada en la auditoría y sin `tamano-distinto`; la de tope + 1 queda `tamano-distinto`. El almacén de prueba anota ahora qué claves se bajan, y el test exige que la primera esté y la segunda no.
- **Comentarios corregidos** en `registro.ts`, `configuracionDeLosModulos.ts` y el test. Lo que dicen vale con el código de hoy y con el de T1-533. No cambió código de producto.

### El rojo, quitando el paso del tope

En una copia temporal se quitó `tamanoMaximoDeArchivo` de `crearTareaDeConciliarPdfsDelActa` en `registro.ts` y se corrió el archivo de tests. La segunda vez, con `modulos/bienes` de `origin/tarea/T1-533` (`8110d643`).

Con `modulos/bienes` de `desarrollo` (`30d5f861`): 4 fallan, 3 pasan.

```text
× … en 1, ese es el tope con que la conciliación mira cada PDF
  → expected [ { level: 50, …(9) } ] to deeply equal [ ObjectContaining{…} ]      (falta tamanoEncontrado: 1048577)
× … en 51, ese es el tope con que la conciliación mira cada PDF
  → expected 'huella-distinta' to be 'huerfana'
× … en 1, la conciliación baja un archivo distinto del registrado que mide justo el tope y no baja uno de un byte más
  → expected { estado: 'huella-distinta', …(3) } to match object { motivo: 'tamano-distinto', …(1) }
× … en 51, la conciliación baja un archivo distinto del registrado que mide justo el tope y no baja uno de un byte más
  → expected { estado: 'huella-distinta', …(5) } to match object { Object (encontrado) }      (falta la huella; tamano: 53477376)
Tests  4 failed | 3 passed (7)
```

Con `modulos/bienes` de T1-533: 3 fallan, 4 pasan.

```text
× … en 1, ese es el tope con que la conciliación mira cada PDF
  → expected [ { level: 50, …(9) } ] to deeply equal [ ObjectContaining{…} ]      (falta tamanoEncontrado: 1048577)
✓ … en 51, ese es el tope con que la conciliación mira cada PDF
× … en 1, la conciliación baja un archivo distinto del registrado que mide justo el tope y no baja uno de un byte más
  → expected { estado: 'huella-distinta', …(3) } to match object { motivo: 'tamano-distinto', …(1) }
× … en 51, la conciliación baja un archivo distinto del registrado que mide justo el tope y no baja uno de un byte más
  → expected { estado: 'huella-distinta', …(5) } to match object { Object (encontrado) }      (falta la huella; tamano: 53477376)
Tests  3 failed | 4 passed (7)
```

El caso de 51 del test viejo queda en verde con T1-533 aunque el worker no pase el tope: ahí lo cuida solo el test nuevo.

### Verificación

- Con el tope puesto, los 7 tests del archivo pasan con `desarrollo` y con `modulos/bienes` de T1-533. Con T1-533 y el test como estaba, sus dos casos fallan (`expected 'huerfana' to be 'huella-distinta'`).
- `apps/worker` completo: 25 archivos, 340 tests en verde, con MinIO. Lint, tipos, límites y trazabilidad, en verde. `apps/api` no se corrió porque no usa nada de lo que cambió; la corrida completa con cobertura queda para el CI.
- El diff lo revisó solo quien lo escribió. Falta la sesión de revisión.

## Para la revisión final

- **Tema:** 11. Asserts cambiados en tests existentes
- **Prioridad:** media
- **Qué cambió:** en `apps/worker/src/conciliarPdfsDelActa.test.ts` cambió lo que prepara un test, no lo que exige. Antes registraba un PDF del acta más grande que el tamaño máximo, lo dejaba intacto en el almacén y pedía que quedara marcado como distinto. Ahora registra uno más chico y en su lugar hay otro archivo, más grande que el máximo. Lo que se comprueba quedó igual, letra por letra. Se cambió porque lo anterior pedía acusar de manipulado a un PDF legítimo, que es lo que corrige T1-533. Se sumó un test que comprueba que el worker usa el máximo configurado: lee un archivo que mide justo eso y no baja uno de un byte más. El funcionamiento del sistema no cambia.
- **Por qué es sensible:** es el test de la revisión automática de los PDF del acta del inventario inicial (contrato 5.4.2). Esa revisión deja una marca final y una alerta de posible manipulación.
- **Qué mirar:** ¿está bien que el test ya no pida marcar como distinto un PDF igual al registrado, solo por ser más grande que el máximo?
- **Si está mal:** el worker podría dejar de usar el máximo configurado sin que un test lo avise. Entonces un archivo cambiado podría quedar marcado sin que la auditoría diga su huella, o bajarse uno más grande que lo permitido. No se borra ningún archivo.
