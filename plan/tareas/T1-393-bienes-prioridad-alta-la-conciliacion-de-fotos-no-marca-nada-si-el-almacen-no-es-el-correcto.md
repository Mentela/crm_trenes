---
id: T1-393
titulo: Bienes: prioridad alta: la conciliación de fotos no marca nada si el almacén no es el correcto
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-207]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

La conciliación da por `fallida`, sin vuelta atrás, una foto que no encuentra en el almacén. Si el worker apunta a otro bucket que la API, o a uno sin retención COMPLIANCE, ninguna foto está: marcaría hasta 500 por hora que sí se subieron. **Tiene que estar antes del primer despliegue a producción** (condición de la sesión de revisión para la PR #416).

## Criterio de aceptación

- **Comprobación previa:** al empezar cada corrida se toma una foto `guardada` reciente y se comprueba que su versión esté en el almacén del worker, con `bloqueadoHasta` no anterior a `retencionMinimaDesde(modificadoEn)`, con la tolerancia que ya usa la conciliación. Si falla, la corrida no marca ninguna foto y el trabajo termina `failed` en pg-boss, con el motivo en el log.
- Sin ninguna foto `guardada` no hay con qué comprobar: la corrida no marca `fallida` ninguna, lo dice en el log y las deja `pendiente`.
- **Tope de falla sistémica:** si la mayoría de las fotos de una corrida da «no está» o `sin-retencion-compliance`, no se marca ninguna y el trabajo termina `failed`. Esto obliga a mirar el lote antes de escribir. El mínimo de fotos desde el que rige el tope es una constante con nombre y motivo: una sola foto perdida se tiene que poder cerrar.
- Tests contra MinIO: bucket equivocado, bucket sin COMPLIANCE, sin fotos guardadas, falla sistémica con la comprobación previa en verde, y una foto perdida entre varias sanas, que sí queda `fallida`.
- Se conserva lo que ya vale: E/S al almacén sin el candado de la línea, cada foto en su transacción, y las que otra corrida tiene tomadas.
- `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 6.1.5 y 6.3.5; ADR 0002; REQ-BIE-005 ([plan/requisitos/BIE.md](../requisitos/BIE.md)).

## Notas

- **Sensible, prioridad alta:** una foto marcada `fallida` por error se pierde como prueba del estado del bien.
- Si cambia un assert existente (por ejemplo, un test que concilia sin ninguna foto guardada), la PR lo lista y lo explica.
