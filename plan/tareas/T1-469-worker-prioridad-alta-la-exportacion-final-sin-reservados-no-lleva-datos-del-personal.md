---
id: T1-469
titulo: Worker: prioridad alta: la exportación final sin reservados no lleva datos del personal
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-455, T1-456, T1-471, T1-473, T1-480]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

La exportación completa del final de la concesión, pedida sin los datos reservados, deja afuera el contenido de los documentos de sucesos, pero lleva la huella de cada versión y de sus firmas: es el SHA-256 del contenido, y un nombre o un legajo solo se recupera probando candidatos. Además lleva `auditoria/registro.csv` entero. El contenido de los documentos ya no está ahí ([T1-471](T1-471-sucesos-prioridad-alta-la-auditoria-de-un-documento-no-lleva-su-contenido.md)). La nota de [T1-455](T1-455-sucesos-prioridad-alta-reservar-el-contenido-de-los-documentos-en-las-exportaciones.md) dice que quedan las huellas y los textos libres. En la auditoría siguen los del plan de respuesta, hasta T1-456, y el fundamento del descarte de un hecho relevante. **Tiene que estar antes de la primera exportación completa con datos reales.**

## Criterio de aceptación

- Sin los datos reservados, ningún texto de `TEXTOS_LIBRES` de sucesos aparece en ningún archivo del paquete, tampoco en `auditoria/registro.csv`, ni los nombres y legajos de un formulario /02 o /05. La única excepción es el fundamento del descarte de un hecho relevante (`descarte_de_hecho_relevante` y `fundamento_del_descarte`), mientras REQ-SUC-006 pida que quede en la auditoría. Con un test que los carga por la API y busca en todos los archivos.
- Se evalúa la huella que la auditoría guarda de cada exportación hecha con los reservados: quien reciba esta sin ellos tendría esa huella y gran parte de las filas, y podría probar valores. O alcanza con declararlo, o en esta entrega conviene otra cosa sin romper la cadena. Si la solución cambia la cadena de auditoría o el ADR 0015, va un ADR en `Propuesta` y la tarea pasa a `bloqueada`.
- Sin los datos reservados, la huella de `sucesos.versiones_de_documento` y la de `sucesos.firmas_de_documento` no salen, ni cualquier otra que `HUELLAS_DE_TEXTOS_RESERVADOS` de sucesos nombra, si su texto no sale en esta exportación. Con ellos, salen completas.
- El manifiesto dice qué columnas quedaron afuera y sigue verificando sobre lo que sale. La cadena de auditoría se sigue pudiendo verificar.
- Las listas de textos y de huellas se leen del punto de entrada que agrega [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md): el worker no las copia. Con test por cada columna. `pnpm verificar` en verde.
- La cabecera de `columnasDeLaExportacion.ts` (`modulos/sucesos/src/dominio`) dice que en `COLUMNAS_PUBLICAS` van catálogos, códigos y textos que arma el sistema. Desde [T1-456](T1-456-sucesos-reservar-los-datos-personales-del-plan-de-respuesta-y-de-dos-eventos.md) hay también textos escritos a mano que se decidió dejar públicos: tiene que decirlo.

## Fuentes

- Ley 25.326, arts. 4 y 10; técnico 9.2.6; ADR 0015; REQ-PLA-011.

## Notas

- **Sensible, prioridad alta:** datos personales que salen de la empresa.
- Vista en la PR #472; la auditoría la sumó la sesión de revisión, 2026-12-25.
- Ampliada por la sesión de revisión en la PR #480, 2026-12-25: depende de [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md), de [T1-480](T1-480-worker-prioridad-alta-la-exportacion-final-reserva-lo-que-cada-evento-declara-reservado.md) y de [T1-456](T1-456-sucesos-reservar-los-datos-personales-del-plan-de-respuesta-y-de-dos-eventos.md) (`sucesos.medida-registrada` publica `autoridad` sin declararla reservada), cubre todos los textos libres y evalúa las huellas de las exportaciones.
