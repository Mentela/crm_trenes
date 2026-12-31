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

- **Primero, antes de tocar `envios.ts`:** un test compara el sello de un contenido fijo con un valor literal. Si cambia lo que se sella, los envíos que esperan en los teléfonos darían 422.
- Anotan y confirman la clave antes de subir: la comunicación a la autoridad de un pasivo detectado, el cierre de una remediación (la foto y el documento), la inspección, la evidencia de una acción correctiva, la medida de contención y el aviso de derrame de un incidente, la versión del SGAS y su acuse, el acuse de la línea de base, la licencia, el documento de un legajo, la gestión social, el certificado de un retiro de residuos y el documento de un pedido de información.
- Con la auditoría ocupada, ninguno deja en el almacén un archivo que nada nombre (un test por ruta para cada flujo, con la cabeza tomada de verdad por otra conexión, contando los objetos del almacén).
- El mismo envío repetido con la misma `Idempotency-Key` deja un solo registro y un archivo por foto o documento (test por flujo). Sin clave, cada archivo subido queda anotado.
- En `src/aplicacion/envios.test.ts`, la lista de los que suben sin anotar queda sin ninguno de los catorce.
- Tienen test propio tres reglas que hoy se pueden sacar con todo en verde: mirar lo guardado antes de `controlar()`, comparar la huella (con un archivo del mismo tamaño) y exigir el modo COMPLIANCE. La relectura con el candado tomado tiene un test que no depende del azar.
- El test que lista los flujos detecta también `almacen?.subir(`, la llamada partida en dos renglones, el almacén con otro nombre, una función exportada en un solo renglón y las subcarpetas. Si alguno no se puede, el `SPEC.md` dice ese límite.
- Un envío ya guardado se busca antes de controlar las fechas, después de exigir el rol y el alcance. Hoy contesta 422 si después se adelantó la toma de posesión (test).
- La regla de los números de T1-683 queda dentro de `controlar`, después de buscar el envío ya guardado, como en puntos y pasivos: el reintento de algo ya guardado contesta como antes (test).
- En las cinco rutas que aceptan varios archivos (inspecciones, implementación de una acción correctiva, medidas de un incidente, comunicación de un pasivo detectado y cierre de una remediación), uno que pasa del máximo da 413 y no deja nada en el almacén, tampoco cuando el grande es el último (un test por ruta).
- El 413 dice cuál archivo es, por ejemplo «Foto 2», y su tamaño en MB. Lo arma ambiente, sin tocar `plataforma/archivos` (test).
- `SPEC.md` deja de decir que la API todavía no pasa el tamaño máximo.
- La consulta de lo anotado y no usado (`SPEC.md`) cubre también estos archivos.
- Si hace falta una migración, no borra ni reescribe datos. Si no entra en una PR legible, se parte en otra tarea antes de cerrarla.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 9; REQ-PLA-003
- `modulos/ambiente/src/aplicacion/envios.ts` (`guardarConArchivos`), de la PR #668

## Notas

- **Sensible, prioridad alta, antes de cargar datos reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 9 (Evidencias que no se pueden borrar).
- Propuesta al partir [T1-665](T1-665-ambiente-prioridad-alta-la-clave-de-un-archivo-se-anota-antes-de-subirlo.md), 2026-12-31, como pidió la sesión de revisión.
- Ajustada el 2026-12-31 por [T2-115](T2-115-plan-seguimientos-de-la-pr-668.md): suma cuatro criterios. Va después de [T1-683](T1-683-ambiente-prioridad-alta-un-numero-fuera-de-rango-no-traba-la-cola-del-telefono.md), que es del mismo módulo (revisión de la PR #668).
- Ajustada el 2026-12-31 por [T2-122](T2-122-plan-partida-de-t2-17-y-seguimientos-de-la-pr-673.md): suma dónde queda la regla de los números (nota de T1-683).
- Ajustada el 2026-12-31 por [T2-123](T2-123-plan-la-frontera-con-la-seguridad-vital-y-seguimientos.md): suma tres criterios sobre el tamaño de los archivos (revisión de la PR #685).
