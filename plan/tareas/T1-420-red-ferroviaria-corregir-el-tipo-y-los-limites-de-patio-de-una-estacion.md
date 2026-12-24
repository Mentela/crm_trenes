---
id: T1-420
titulo: Red ferroviaria: corregir el tipo y los límites de patio de una estación
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-379]
requisitos: [REQ-RED-012, REQ-RED-033]
requiere_humano: true
---

## Objetivo

[T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md) corrige el nombre y el km de una estación. El tipo (estación, apeadero, puerto o patio) y los km de inicio y fin de un patio no guardan versiones y no se pueden corregir. **Tiene que estar antes de la primera toma de posesión** (condición de la sesión de revisión para la PR #442).

## Criterio de aceptación

- Se pueden corregir el tipo y los límites de patio. Un patio tiene los dos límites, distintos; los demás tipos, ninguno (reglamento operativo art. 14).
- El km del patio queda entre sus límites. Si hay que mover las dos cosas, van en el mismo pedido.
- La corrección distingue dos casos. «Estaba mal cargado»: con motivo, vale desde el principio de la versión equivocada. «Cambió tal día»: con fecha, vale desde ese día.
- Nada se pisa ni se borra. Queda registrado qué decía antes, quién lo cambió, cuándo y por qué. La lectura a una fecha anterior a un cambio sigue dando lo que regía ese día, con test.
- Escribe solo el rol `concesionario`, con alcance sobre la línea o el ramal; la AC, la CNRT y los demás roles solo leen (403). Motivo obligatorio (422 si falta). No hay ruta `DELETE`.
- Si dos estaciones se cargaron con los nombres cruzados y el anexo 2 ya se importó, corregir los nombres deja las coordenadas cruzadas: hay cómo corregir la posición de una estación, con las mismas reglas.
- El inventario congelado con el acta no cambia, con test.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Reglamento operativo art. 14 y 310; contrato 5.4.2; REQ-RED-012 y REQ-RED-033.

## Notas

- **Sensible:** cambia el inventario de la concesión. Prioridad media.
- Pedida por la sesión de revisión en la PR #442, 2026-12-24. El criterio de las coordenadas se sumó el mismo día. Si T1-419 ya se integró, usa su mismo modelo de versiones.
