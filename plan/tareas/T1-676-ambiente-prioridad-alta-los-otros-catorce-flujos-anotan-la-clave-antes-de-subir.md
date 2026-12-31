---
id: T1-676
titulo: Ambiente: prioridad alta: los otros catorce flujos anotan la clave de un archivo antes de subirlo
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-665]
requisitos: []
requiere_humano: true
---

## Objetivo

[T1-665](T1-665-ambiente-prioridad-alta-la-clave-de-un-archivo-se-anota-antes-de-subirlo.md) se partió en dos. La PR #668 cubre lo que se carga sin conexión: los puntos y los pasivos de la línea de base. Los otros catorce flujos de ambiente suben el archivo al almacén, que no se puede vaciar, y después auditan. Si la auditoría está ocupada, el pedido contesta 503, no se guarda nada y el archivo queda sin nada que lo nombre. Cada reintento sube otra copia. Una foto puede mostrar personas.

## Criterio de aceptación

- Anotan y confirman la clave antes de subir: la comunicación a la autoridad de un pasivo detectado, el cierre de una remediación (la foto y el documento), la inspección, la evidencia de una acción correctiva, la medida de contención y el aviso de derrame de un incidente, la versión del SGAS y su acuse, el acuse de la línea de base, la licencia, el documento de un legajo, la gestión social, el certificado de un retiro de residuos y el documento de un pedido de información.
- Con la auditoría ocupada, ninguno deja en el almacén un archivo que nada nombre (un test por ruta para cada flujo, con la cabeza tomada de verdad por otra conexión, contando los objetos del almacén).
- El mismo envío repetido con la misma `Idempotency-Key` deja un solo registro y un archivo por foto o documento (test por flujo). Sin clave, cada archivo subido queda anotado.
- En `src/aplicacion/envios.test.ts`, la lista de los que suben sin anotar queda sin ninguno de los catorce.
- La consulta de lo anotado y no usado (`SPEC.md`) cubre también estos archivos.
- Si hace falta una migración, no borra ni reescribe datos. Si no entra en una PR legible, se parte en otra tarea antes de cerrarla.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 9; REQ-PLA-003
- `modulos/ambiente/src/aplicacion/envios.ts` (`guardarConArchivos`), de la PR #668

## Notas

- **Sensible, prioridad alta, antes de cargar datos reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 9 (Evidencias que no se pueden borrar).
- Propuesta al partir [T1-665](T1-665-ambiente-prioridad-alta-la-clave-de-un-archivo-se-anota-antes-de-subirlo.md), 2026-12-31, como pidió la sesión de revisión.
