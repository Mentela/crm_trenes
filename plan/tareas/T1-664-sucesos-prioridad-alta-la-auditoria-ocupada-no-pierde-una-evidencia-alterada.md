---
id: T1-664
titulo: Sucesos: prioridad alta: la auditoría ocupada no pierde una evidencia alterada
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-633, T1-640]
requisitos: [REQ-SUC-010]
requiere_humano: true
---

## Objetivo

Con la auditoría ocupada, exportar o verificar un expediente que tiene una evidencia alterada contesta 503. No queda registro ni aviso en el log de cuál es. No se entrega nada alterado, y al repetir el pedido vuelve a detectarse; si nadie lo repite, el rastro se pierde.

Además, el acuse de un envío a la CNRT se sube al almacén antes de auditar: con un 503 queda sin nada que lo nombre.

## Criterio de aceptación

- Con la auditoría ocupada, exportar (técnico 8.4.2) y verificar contestan el 503 con su espera, y el log dice qué evidencia se vio alterada: el suceso, el id de la evidencia y la huella esperada. Sin nombres de archivo ni datos de personas (test).
- Al repetir con la auditoría libre, queda registrada una sola vez (test con la cabeza tomada de verdad).
- **La clave se anota y se confirma antes de subir,** como `registrarActa` de la red (`modulos/red-ferroviaria/src/aplicacion/actaDeTdP.ts`) o `cargas_de_evidencia` de sucesos. Con la auditoría ocupada no queda en el almacén ningún archivo que nada nombre (test con la cabeza tomada de verdad por otra conexión, contando los objetos del almacén).
- Lo mismo para el acuse de un envío a la CNRT (`documentosALaCnrt.ts`).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-SUC-010; técnico 8.4.2; Ley 25.326, art. 9
- `modulos/sucesos/src/aplicacion/exportacion.ts` (`escribirEvidencias`) y `evidencias.ts`

## Notas

- **Sensible, prioridad alta, antes de cargar datos reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 9 (Evidencias que no se pueden borrar).
- Espera a [T1-633](T1-633-sucesos-prioridad-alta-la-cnrt-ve-que-se-anulo-un-envio.md), que cambia `exportacion.ts` y `documentosALaCnrt.ts`.
- Comprobado el 2026-12-31 con la base, el almacén y la auditoría tomada de verdad, sobre la rama de la PR #641.
- Pedida por la sesión de revisión al leer la PR #641, 2026-12-31. No la frena.
