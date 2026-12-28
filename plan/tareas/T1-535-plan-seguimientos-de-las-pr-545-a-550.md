---
id: T1-535
titulo: Plan: seguimientos de las PR 545 a 550
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Anotar en la revisión final lo que se integró entre las PR #545 y #550, dar por cumplidas las condiciones que cerraron y cargar las tareas que pidió la sesión de revisión.

## Criterio de aceptación

- `plan/revision-final.md` tiene las filas de las PR #545, #546, #547, #548, #549 y #550, sin tocar las que ya estaban.
- `plan/handoff-cierre.md` y `plan/decisiones.md` dicen qué condiciones se cumplieron y cuáles faltan.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:** [T1-536](T1-536-bienes-salida-para-una-foto-que-esta-en-el-almacen-y-no-se-puede-asentar.md), [T1-537](T1-537-nucleo-el-codigo-de-un-error-y-el-camino-de-una-direccion-sin-datos.md), [T1-538](T1-538-api-el-log-no-lleva-el-servidor-de-la-direccion-y-una-plantilla-que-no-se-lee-frena-la-escritura.md), [T1-539](T1-539-identidad-usa-la-funcion-comun-del-camino-de-la-direccion.md), [T1-540](T1-540-worker-la-cola-de-las-tareas-programadas-no-guarda-el-mensaje-del-error.md), [T1-541](T1-541-eventos-la-cola-de-los-suscriptores-no-guarda-el-mensaje-del-error.md), [T1-542](T1-542-archivos-el-minio-de-prueba-espera-antes-de-probar-otro-puerto.md). No cambia ninguna tarea que ya estaba.
- **Orden:** T1-537 va primero; la esperan T1-538 a T1-541. T1-540 y T1-541 son condición de cargar datos reales.
- **T1-542:** el reintento del puerto ya existía; lo que falta es la espera entre intentos.
- **Condiciones de la primera toma de posesión que faltan:** T1-420, T1-422, T1-500, T1-517 y T1-534.
- Las PR #543, #551 y #552 no estaban integradas al escribirla: van en la próxima PR de plan.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** el handoff da por cumplidas cinco condiciones: los datos de personas en la auditoría de ambiente (T1-498), la dirección de los pedidos en la auditoría (T1-527), el mensaje de error de una exportación (T1-512), el freno del STC que se podía esquivar (T1-526) y la salida de las fotos perdidas (T1-423). Suma dos condiciones: T1-540 y T1-541, antes de cargar datos reales, y T1-536, antes de cerrar el primer informe inicial. Dice que antes de confirmar el cierre de una foto siempre hay que mirar si cambió el almacén, y que falta definir quién guarda y lee los logs. No cambia código.
- **Por qué es sensible:** dice qué falta y qué no falta antes de cargar datos reales y antes de la primera toma de posesión. Si algo figura cumplido y no lo está, nadie lo va a mirar.
- **Qué mirar:** ¿quién va a guardar y leer los logs en producción, y por cuánto tiempo? Pueden llevar datos de personas y todavía no está definido.
- **Si está mal:** se cambia en otra PR de plan. Mientras T1-540 y T1-541 no estén, no se cargan datos reales.
