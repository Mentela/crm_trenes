---
id: T1-545
titulo: Plan: seguimientos de las PR 555 a 562
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Anotar en la revisión final las PR #555, #557, #560, #561 y #562, poner al día las condiciones para cargar datos reales y cargar las dos tareas que salieron de esas revisiones.

## Criterio de aceptación

- `plan/revision-final.md` tiene las filas de esas cinco PR, sin tocar las que ya estaban.
- `plan/handoff-cierre.md` y `plan/decisiones.md` dicen qué se cumplió, qué falta y qué se decidió.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:** [T1-546](T1-546-nucleo-la-direccion-que-empieza-con-dos-barras-no-deja-el-usuario-ni-la-clave.md), condición antes de cargar datos reales, y [T1-547](T1-547-eventos-una-suscripcion-no-admite-usuario-ni-clave-en-la-direccion.md), sin apuro.
- **Tarea que cambia:** [T1-540](T1-540-worker-la-cola-de-las-tareas-programadas-no-guarda-el-mensaje-del-error.md) suma tres criterios que salieron de la PR #560: el texto del log, los bytes y los errores que fallan al leerlos, y correr los tests con Node 24.
- Las PR #556 (T1-537) y #558 (T1-407) no son sensibles: no llevan fila.
- Las PR #543, #551, #554 y #559 no estaban integradas al escribirla: van en la próxima PR de plan.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** el handoff da por cumplida la cola de los avisos entre módulos (T1-541), que era condición para cargar datos reales, y suma T1-546 a esa condición: hay una forma de escribir una dirección que todavía deja la clave en el log. Suma una condición del primer despliegue: producción nunca usa `LOG_LEVEL=trace`. T1-540 suma criterios. T1-547 propone rechazar una suscripción cuya dirección trae usuario y clave. No cambia código.
- **Por qué es sensible:** dice qué falta y qué no antes de cargar datos de personas (Ley 25.326).
- **Qué mirar:** ¿quién va a guardar y leer los logs de producción, y por cuánto tiempo? Cada vez más errores quedan solo ahí, y pueden citar datos de personas.
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
