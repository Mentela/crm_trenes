---
id: T1-544
titulo: Worker: el test del tope de tamaño de los PDF del acta usa un archivo distinto del registrado
etapa: 1
modulo: apps/worker
estado: lista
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
