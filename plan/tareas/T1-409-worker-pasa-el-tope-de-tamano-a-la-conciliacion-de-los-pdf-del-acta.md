---
id: T1-409
titulo: Worker: pasa el tope de tamaño de archivo a la conciliación de los PDF del acta
etapa: 1
modulo: apps/worker
estado: lista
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
