---
id: T1-378
titulo: Red: crm_app escribe en el esquema red lo que piden las rutas de escritura de red-ferroviaria, y nada más
etapa: 1
modulo: plataforma/red
estado: hecha
depende: [T1-230]
requisitos: [REQ-PLA-007]
requiere_humano: true
---

## Objetivo

Seguimiento de T1-375 (datos de prueba), 2026-12-22. La red no se puede cargar por la API: `modulos/red-ferroviaria` solo tiene rutas `GET` y `crm_app` solo tiene `SELECT` en `red` ([T1-230](T1-230-red-prioridad-alta-crm-app-lee-la-red-con-usage-y-select-y-nada-mas.md)). Esa tarea dejó dicho que quien monte una escritura abre la de los permisos. Es esta; las rutas son [T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md).

## Criterio de aceptación

- Migración nueva en `plataforma/red/db/migraciones` que otorga a `crm_app`, con `plataforma.otorgar_a_app`, solo lo que usan las escrituras de `src/escritura.ts` que montan T1-379 y [T1-382](T1-382-red-ferroviaria-rutas-de-los-cambios-de-extension-con-acto-y-confirmacion.md). La cabecera de `0003-app-lee-la-red.sql` lista lo que hace falta: `INSERT` en las tablas que escribe; `INSERT` en `calibracion` por los triggers; `UPDATE` en las versionadas. Nunca `DELETE`, `TRUNCATE` ni privilegios por defecto.
- Tests con `REQ-PLA-007` en el título y la credencial `crm_app`: cada escritura que montan esas dos tareas funciona, y todo lo demás da `42501`.
- `permisos.test.ts` fija hoy que la aplicación solo lee. Los asserts que cambian son los de los privilegios que se otorgan acá: la PR los lista uno por uno y no afloja ningún otro.
- `pnpm verificar` en verde.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §1; [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md); `plan/decisiones.md`, 2026-12-09, «Permisos de `crm_app` sobre el esquema `red`».

## Notas

- **Humana:** abre a la aplicación la historia de la red, que esa decisión dejó cerrada hasta que hubiera rutas.
- **Plan (2026-12-24).** 1) Tests en `plataforma/red/src/permisos.test.ts`: cada función de `src/escritura.ts` como `crm_app`, lo que sigue prohibido y el catálogo; en rojo contra las tres migraciones anteriores (15 casos). 2) Migración `0004-app-escribe-la-red.sql`. 3) Verde, `pnpm verificar`, revisión.
- **Hecho.** `plataforma/red/db/migraciones/0004-app-escribe-la-red.sql` otorga a `crm_app` INSERT en `lineas`, `ramales` y `estaciones` (con `plataforma.otorgar_a_app`); INSERT por columna, sin `vigente_hasta`, en `ejes`, `puntos_fijos` y `km_de_estaciones`; y UPDATE solo de `vigente_hasta` en esas tres. En `calibracion` no otorga nada: los triggers que la escriben corren con los derechos de su dueño (`security definer`). Sin DELETE, TRUNCATE, secuencias ni privilegios por defecto.
- **Corregido en la revisión de la PR #423.** El INSERT era por tabla en las siete. Con eso `crm_app` podía agregar una versión ya cerrada en el pasado y reescribir dónde caía una estación años atrás. Ahora una versión solo nace abierta, con su test. Además, `calibrar_eje` y `calibrar_punto_fijo` perdieron el EXECUTE de PUBLIC, para que nadie los cuelgue de una tabla propia.
- **Desvío a favor de menos permiso.** El criterio pide `plataforma.otorgar_a_app`, que otorga la tabla entera. El UPDATE va con `grant update (vigente_hasta) … to crm_app` porque es la única columna que cambian `cerrarUltimaVersion` y las bajas, y alcanza para su `for update`. Así pisar el km, el eje o el inicio de una versión sigue dando 42501.
- **Asserts que cambian en `permisos.test.ts`, uno por uno:**
  - «insert en `<tabla>`» (siete casos, 42501): se quitan los de las seis tablas donde ahora se otorga; el de `calibracion` sigue, en su propio test. Los reemplazan los tests que llaman a cada función como `crm_app`.
  - «`darDeAltaRamal` dentro de la transacción falla con permiso denegado y no deja nada»: ahora funciona. Quedan el alta de línea y ramal, y una escritura que se revierte sin dejar nada.
  - Catálogo: `insert` pasa de falso a verdadero en `lineas`, `ramales` y `estaciones`, e `insert_columna` en esas tres y en las tres por versiones. `calibracion` sigue sin nada. Un test nuevo fija las once columnas que se pueden completar en las tablas por versiones.
  - Catálogo, `ejes`, `puntos_fijos` y `km_de_estaciones`: `update_columna` pasa de falso a verdadero. Un test nuevo fija que las únicas columnas son las tres `vigente_hasta`.
  - Sin cambios: update, delete y truncate con 42501 en las siete tablas; `update`, `delete`, `truncate`, `references` y `trigger` en falso; esquema, secuencias y privilegios por defecto.
- **No se otorgó, y T1-379 lo va a necesitar:** corregir el **nombre** de una línea, un ramal o una estación. Ninguna función de `src/escritura.ts` lo hace y `crm_app` no tiene UPDATE en esas tablas. Pide antes una tarea de `plataforma/red` con la función (el nombre hoy no guarda historia) y su permiso. El km de una estación sí se corrige, con `cambiarKmDeEstacion`.
- **Límites conocidos.** La base no distingue quién es el usuario: el rol, el alcance, el acto y la confirmación los controlan las rutas. `crm_worker` hereda de `crm_app` (ADR 0018), así que también recibe estos permisos. `crm_app` puede agregar una versión abierta que empiece en el pasado en un tramo sin versión: lo necesita la carga inicial.
- **Queda viejo:** dicen que `crm_app` solo lee la red los comentarios de `src/entorno.test-utils.ts` en `modulos/acceso`, `modulos/ambiente`, `modulos/bienes` y `modulos/peaje`, y el README de `apps/datos-de-prueba`. Son de otros módulos y no se tocaron: se corrigen en T1-379 y T1-380 o en una tarea aparte.
- **Revisión.** La sesión no tenía herramienta de subagentes: los roles `revisor-codigo` y `revisor-seguridad` se aplicaron en el mismo contexto, no en uno limpio; sin hallazgos críticos ni altos.

## Para la revisión final

- **Tema:** 8. Identidad y permisos de la base
- **Prioridad:** alta
- **Qué cambió:** la credencial con que atiende la aplicación, que solo podía leer la red ferroviaria, ahora puede agregar líneas, ramales, ejes, puntos fijos y estaciones, y poner la fecha de baja a una versión del eje, de un punto fijo o del km de una estación. No puede borrar ni cambiar lo ya cargado. Tampoco agregar una versión ya cerrada en el pasado. El worker hereda los mismos permisos.
  En `plataforma/red/src/permisos.test.ts` se exigía que la aplicación no pudiera agregar nada en las siete tablas ni cambiar ninguna columna; ahora se exige que pueda agregar en seis, en tres de ellas sin completar la fecha de baja, y cambiar solo esa fecha en tres. Se quitaron los casos de alta rechazada en esas seis y el del alta de un ramal rechazada.
- **Por qué es sensible:** la red define qué forma parte de la concesión y dónde ocurre cada hecho. Hasta ahora la base frenaba cualquier escritura de la aplicación; desde ahora el control de quién carga y con qué acto queda en las rutas de T1-379 y T1-382.
- **Qué mirar:** ¿se acepta que la base permita agregar y dar de baja, y que el rol, el alcance, el acto del Concedente y la confirmación de otra persona los controlen solo las rutas?
- **Si está mal:** un error en una ruta podría agregar un ramal o una estación, o dar de baja una versión, sin que la base lo frene. Una baja ya puesta no se puede quitar desde la aplicación. Se corrige con una migración que retire los permisos; ninguna ruta los usa al integrar esta tarea.
