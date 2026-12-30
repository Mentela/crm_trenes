---
id: T1-602
titulo: Plan: archivo del envío a la CNRT y códigos de Fastify en el log
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que decidió la sesión de revisión en las PR #604 y #610, y anotar en la revisión final lo integrado después de la #606.

## Criterio de aceptación

- `plan/revision-final.md` tiene las filas de las PR #604, #607 y #608, sin tocar las que ya estaban.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- [T1-601](T1-601-bienes-tope-de-descargas-de-los-pdf-por-usuario-y-documento.md) (bienes) suma el tope de descargas a la vez y cuatro ajustes de la revisión de la #604. Sigue `lista` y con las mismas condiciones.
- [T1-603](T1-603-sucesos-el-archivo-del-envio-a-la-cnrt-se-compara-con-su-huella-y-sus-errores-no-nombran-la-clave.md) (sucesos) va después de [T1-559](T1-559-sucesos-prioridad-alta-el-mismo-texto-reservado-no-sale-en-claro-sin-decidirlo.md), que toca el mismo archivo.
- `plan/handoff-cierre.md` y `plan/decisiones.md` siguen esperando a la PR #587, como dice [T1-578](T1-578-plan-seguimientos-de-las-pr-584-a-591.md).
- Las PR #579, #582, #589, #596, #597, #601, #609 y #610 no estaban integradas al escribir esta: sus filas van en el plan que siga.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** T1-601, que ya existía, suma un tope de descargas a la vez y cuatro ajustes de los errores y los permisos de la descarga de los PDF. Se suman dos tareas: T1-603 compara el archivo de un envío a la CNRT con lo registrado y saca de los errores dónde está guardado, y T1-604 mejora el resumen de los errores en el log. No cambia código.
- **Por qué es sensible:** hasta T1-603, un archivo cambiado en el almacén se entrega como si fuera el que se envió a la CNRT, y un error puede mostrar dónde está guardado (Ley 25.326, art. 9).
- **Qué mirar:** ¿están hechas T1-601 antes de darle acceso a la CNRT con datos reales, y T1-603 antes del primer envío real?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
