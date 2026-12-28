---
id: T1-552
titulo: Plan: seguimientos de las PR 543 a 569
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Anotar en la revisión final las PR integradas desde la #554, dar por cumplido lo que cierran y cargar las tareas que salieron de la revisión de la #543, la #567 y la #569.

## Criterio de aceptación

- `plan/revision-final.md` tiene las filas de las PR #543, #554, #564, #565, #566 y #567, sin tocar las que ya estaban.
- `plan/handoff-cierre.md` y `plan/decisiones.md` dicen qué se cumplió, qué falta y qué se decidió.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas de la red:** [T1-556](T1-556-red-ferroviaria-prioridad-alta-ninguna-correccion-cambia-o-deja-atras-otra-version-sin-avisar.md) y [T1-560](T1-560-red-ferroviaria-prioridad-alta-una-correccion-armada-antes-de-correr-el-tramo-da-409.md), condición de la primera toma de posesión y de cargar la red real; [T1-561](T1-561-red-ferroviaria-mensajes-tope-y-tests-de-las-correcciones-despues-de-correr.md), de la red real. Van en ese orden, una por vez.
- **Tareas nuevas de sucesos,** condición del primer envío real a la CNRT: [T1-553](T1-553-sucesos-prioridad-alta-un-documento-que-nunca-se-mando-no-lo-ve-un-externo.md), [T1-554](T1-554-sucesos-prioridad-alta-marcar-en-la-pantalla-lo-que-se-reserva-a-mano.md), [T1-555](T1-555-sucesos-prioridad-alta-que-textos-libres-de-un-suceso-leen-los-externos.md) y [T1-559](T1-559-sucesos-prioridad-alta-el-mismo-texto-reservado-no-sale-en-claro-sin-decidirlo.md).
- **Tareas nuevas sobre el log,** condición antes de cargar datos reales: [T1-557](T1-557-bienes-prioridad-alta-el-log-no-lleva-lo-que-contesta-el-almacen.md) (bienes) y [T1-558](T1-558-sucesos-prioridad-alta-el-log-no-lleva-lo-que-contesta-el-almacen.md) (sucesos).
- **Tareas que cambian:** [T1-550](T1-550-eventos-un-evento-interno-no-sale-a-un-sistema-externo.md) y [T1-551](T1-551-sucesos-los-eventos-que-no-tiene-que-recibir-un-externo-son-internos.md), porque a un sistema externo sale solo lo declarado externo; [T2-26](T2-26-trafico-otras-redes-y-operadores.md) y [T2-86](T2-86-eventos-suscripciones-por-empresa.md) siguen esa regla. [T1-533](T1-533-bienes-bajar-el-tope-de-tamano-no-marca-como-distinto-un-pdf-del-acta.md) suma la dependencia de T1-544. En [T1-494](T1-494-sucesos-prioridad-alta-reservar-a-mano-una-causa-o-una-medida-al-emitir.md), [T1-517](T1-517-red-ferroviaria-prioridad-alta-despues-de-correr-un-tramo-los-km-se-comparan-en-una-misma-numeracion.md) y [T1-546](T1-546-nucleo-la-direccion-que-empieza-con-dos-barras-no-deja-el-usuario-ni-la-clave.md), ya integradas, se corrige la nota y no la sección para la revisión final.
- La PR #568 (T1-549) no es sensible: no lleva fila. Las #569 y #570 no estaban integradas al escribirla: van en la próxima PR de plan.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** se suman nueve tareas y cambian las condiciones. Antes del primer envío real a la CNRT faltan T1-553, T1-554, T1-555 y T1-559. Antes de cargar datos reales se agregan T1-557 y T1-558. Antes de la primera toma de posesión, T1-556 y T1-560 reemplazan a T1-517, que ya está. T1-550, T1-551, T2-26 y T2-86 pasan a la regla de que a un sistema externo sale solo lo que se declaró externo. En T1-533, T1-494, T1-517 y T1-546 cambian la dependencia o la nota. No cambia código.
- **Por qué es sensible:** dice qué falta y qué no antes de mandar algo a la autoridad, de cargar datos de personas (Ley 25.326) y de registrar un acta que después no se puede cambiar (contrato 9.6.7).
- **Qué mirar:** ¿está bien que un documento cuyo único envío se anotó por error deje de verse para la CNRT? ¿Y que a otro sistema no le llegue nada que no se haya declarado externo?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
