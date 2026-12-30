---
id: T1-648
titulo: Bienes: prioridad alta: responder y auditar bien con la auditoría ocupada
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-640, T1-642]
requisitos: [REQ-PLA-003, REQ-BIE-005]
requiere_humano: true
---

## Objetivo

Con el tope de [T1-640](T1-640-auditoria-prioridad-alta-tope-general-de-espera-de-la-cabeza.md), varias operaciones de bienes contestan mal o dejan un dato solo en el log cuando la auditoría está ocupada. Y una, la importación de un anexo, es la que más la ocupa.

## Criterio de aceptación

Tests vistos en rojo antes, con la auditoría tomada por otra conexión.

- **Importar un anexo** no retiene la auditoría mientras procesa las filas: audita al final y no pierde ningún registro. Con 700 filas la retiene menos de 2 s (hoy, unos 6). Lo mismo al cerrar un informe conjunto con muchas ocupaciones.
- **Alta de una observación con fotos:** si la auditoría se ocupa después de registrar la observación, contesta 503 con el tiempo de espera, dice que la observación ya está y que falta sumarle las fotos. Hoy contesta 409 y pide repetir: quien obedece carga la observación dos veces, con otra copia de la foto que no se puede borrar.
- **Un PDF alterado que se detectó queda en la auditoría** aunque la verificación falle porque estaba ocupada: se reintenta unas pocas veces antes de dejarlo solo en el log.
- **Las conciliaciones de fotos y de PDF del acta** tratan ese error como transitorio: hoy la corrida termina como fallida, con una alarma falsa.
- **Un archivo ya subido cuyo intento no se pudo auditar** deja en el log su clave, su versión y su huella, sin datos de personas.
- La descripción de la API, `SPEC.md` y el comentario de `conElIntentoAuditado` dicen lo que pasa ahora con la espera de la constatación.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003 y REQ-BIE-005; contrato 5.4.2, 6.3.5 y 9.6.7; Ley 25.326, art. 9
- `modulos/bienes/src/aplicacion/`: `anexos.ts`, `observaciones.ts`, `lecturaDeLosPdf.ts` (`auditarLoVisto`), `conciliacionDeFotos.ts`, `conciliacionDePdfsDelActa.ts` y `constatacionDelReclamo.ts`

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas). Si es mucho para una PR, el anexo va primero y el resto en otra tarea.
- **Va antes de cargar los anexos reales.** Hasta entonces, mientras se importa uno grande, las demás escrituras y las consultas de la CNRT, que también se auditan, pueden recibir 503.
- La encontró la revisión de la PR #641, 2026-12-30.
