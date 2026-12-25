---
id: T1-422
titulo: Red ferroviaria: prioridad alta: rutas para cambiar la situación, los responsables y el eje, y registrar acciones legales
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-379]
requisitos: [REQ-RED-005, REQ-RED-006, REQ-RED-014, REQ-RED-024]
requiere_humano: true
---

## Objetivo

La situación de un tramo, su responsable de mantenimiento o circulación y el eje de un ramal solo se cargan por la carga inicial ([T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md)), que se cierra con el Acta de TdP. Las acciones legales contra un paso no autorizado no tienen ninguna ruta. Son cosas que cambian durante toda la concesión: sin rutas, un tramo no se puede clausurar ni asignar a un subcontratista, y un paso no autorizado sigue expuesto a la multa aunque la acción legal se haya iniciado. **Tiene que estar antes de la primera toma de posesión** (condición de la sesión de revisión para la PR #443).

## Criterio de aceptación

- Rutas sobre los casos de uso que ya existen: `cambiarSituacion`, `asignarResponsable`, `darDeBajaResponsable`, `registrarEjeDeRamal` y `registrarAccionLegalDePaso`. Valen antes y después del Acta de TdP.
- La situación lleva fecha, causa y acto. Un tramo no operativo pasa a «en operación» solo con la habilitación de la obra que lo rehabilita (REQ-RED-005).
- Asignar un tramo a un subcontratista exige la autorización del Concedente registrada (REQ-RED-006): sin ella, 422.
- La baja de una asignación a plazo fijo puede adelantar su fin, con motivo y auditoría, sin borrar el fin anterior. Alargarlo no entra: eso es otra asignación. Hoy `darDeBajaResponsable` la rechaza porque ya tiene fecha de fin, y el tramo no se puede correr hasta que venza (T1-434).
- Una asignación de responsable cargada por error se puede anular antes del Acta de TdP, y no solo terminar: con motivo, sin borrarla, y no cuenta a ninguna fecha. Con un acta registrada o pendiente, 409.
- La acción legal lleva fecha, tipo y constancia, y saca el paso del listado de exposición desde su fecha.
- Escribe solo el rol `concesionario`, con alcance sobre la línea o el ramal; los demás solo leen (403). Nunca se borra: los cambios van por vigencia. No cambian la extensión ni el inventario congelado, con test.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.4, 21.1 y 21.2; anexo IV 5.3.3; REQ-RED-005, REQ-RED-006, REQ-RED-014 y REQ-RED-024.

## Notas

- **Sensible, prioridad alta:** quién es responsable de un tramo decide qué ve un subcontratista (contrato 7.2.10.2).
- El plazo fijo lo sumó la sesión de revisión en la PR #520, 2026-12-25.
- Seguimiento de la PR #442. La baja de un paso a nivel y la afectación de tramos van en [T1-382](T1-382-red-ferroviaria-rutas-de-los-cambios-de-extension-con-acto-y-confirmacion.md).
