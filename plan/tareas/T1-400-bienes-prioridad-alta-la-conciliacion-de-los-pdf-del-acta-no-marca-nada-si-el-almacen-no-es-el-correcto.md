---
id: T1-400
titulo: Bienes: prioridad alta: la conciliación de los PDF del acta no marca nada si el almacén no es el correcto
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-218, T1-393]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

[T1-218](T1-218-worker-registrar-la-conciliacion-de-los-pdf-huerfanos-del-acta-del-inventario-inicial.md) puso en marcha la conciliación de los PDF del acta del inventario inicial. Con el worker apuntado a otro bucket, o a uno vacío, marca `fallida` cada hora hasta 500 intenciones cuyo PDF sí se subió. Cada marca queda en la auditoría encadenada y a los 30 días es final. [T1-393](T1-393-bienes-prioridad-alta-la-conciliacion-de-fotos-no-marca-nada-si-el-almacen-no-es-el-correcto.md) ya lo evita en las fotos. **Tiene que estar antes del primer despliegue a producción** (condición de la sesión de revisión para la PR #428).

## Criterio de aceptación

- **Comprobación previa del almacén**, como en T1-393, con un PDF `asentada` reciente: si falla, la corrida no marca ninguna intención y el trabajo termina `failed`, con el motivo en el log. Sin ningún PDF asentado no marca `fallida` ninguna, lo dice en el log y las deja `pendiente`.
- **Tope de falla sistémica, por línea y absoluto**, con las mismas reglas de T1-393: por encima no se marca ninguna de esa línea y la corrida termina `failed`.
- **Tope de tamaño:** `crearTareaDeConciliarPdfsDelActa` recibe `tamanoMaximoDeArchivo` y lo usa en lugar de los 50 MiB fijos. Un test con un PDF más grande que 50 MiB y un tope mayor no lo marca `huella-distinta`.
- **Error aislado:** si la base rechaza la escritura de una intención, las demás de la corrida se concilian igual y el trabajo termina `failed`.
- **Cada marca publica su evento en el outbox**, en la misma transacción que la audita. Hoy solo audita.
- Tests contra MinIO: bucket equivocado, sin PDF asentados, falla sistémica con la comprobación previa en verde y un PDF perdido entre varios sanos, que sí queda `fallida`.
- `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2; ADR 0002 y 0017; REQ-BIE-006 ([plan/requisitos/BIE.md](../requisitos/BIE.md)).

## Notas

- **Sensible, prioridad alta:** son los PDF del Acta de TdP y sus comunicaciones.
- Dónde mirar: `src/aplicacion/conciliacionDePdfsDelActa.ts` (`TOPE_PARA_REEXAMINAR_UNA_FALLIDA_MS`, la rama `ausente` y el recorrido de la corrida) y `src/worker.ts`.
- Mientras tanto, el worker no arranca si `ARCHIVOS_TAMANO_MAXIMO_MB` no es 50. Al terminar, `apps/worker` pasa el tope y saca ese control: va en otra tarea, por ser otro paquete.
