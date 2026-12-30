# @crm/operacion

Avisos para la persona que opera el sistema ([ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md) y sus enmiendas). Esquema `operacion`, tabla `avisos`. El primero que lo usa es el worker, cuando no puede borrar un resto de una exportación, que puede tener datos personales en claro (Ley 25.326, art. 9). La ruta de la API y la pantalla son de `apps/api` y `apps/web`.

No sirve para lo que tiene que ser independiente de quien administra la base: esa persona puede cambiar la tabla (ADR 0021).

## Funciones

Todas reciben una conexión o la `Transaction` del caso de uso. Las que escriben reciben también el `auditar` de `@crm/auditoria`, y si auditar falla no queda nada.

| Función | Quién | Qué hace |
| --- | --- | --- |
| `dejarAviso` | worker | Abre un aviso. Si ese problema ya tiene uno abierto, solo actualiza la última revisión, sin auditar |
| `darPorResuelto` | worker | Cierra el abierto de ese problema. Devuelve `false` si no había |
| `abiertosDelDisco` | worker | Los problemas abiertos de un disco, para compararlos con lo que hay en él, también después de reiniciar |
| `cerrarAvisoAMano` | API | Una persona cierra el de una máquina dada de baja. Motivos: `carpeta-borrada-a-mano`, `volumen-destruido` |
| `listarAvisos` | API | Los abiertos y los resueltos en los últimos 30 días |

`cerrarAvisoAMano` responde 422 (`motivo-invalido`) si el motivo no está en la lista, 404 si el aviso no existe y 409 si ya está resuelto; en ese caso no cambia quién lo cerró.

## Reglas

- **Uno abierto por problema:** tipo, disco y ruta. Lo asegura un índice único. Si el problema vuelve después de resuelto, es otro aviso.
- **El disco no es la máquina.** `disco` es un id propio y estable de cada disco (8 a 64 letras, dígitos, guiones o guiones bajos). Dos máquinas con el mismo nombre por error no se cierran los avisos entre sí. `maquina` solo sirve para que una persona la encuentre.
- **De quien llama:** dar por resuelto solo si pudo leer la carpeta que contiene el resto; dar el id del disco, que nunca se arma con el nombre de la máquina; controlar el rol `administracion` y auditar la consulta de `listarAvisos`, que devuelve la máquina y la ruta.
- **El código** es el del sistema (`EACCES`). Lo que no parece un código, como el mensaje de un error, se guarda como `SIN_CODIGO`.
- **Los tipos** son una lista cerrada en [src/avisos.ts](src/avisos.ts). Sumar uno no lleva una migración.
- **Un aviso resuelto no cambia ni se reabre.** Lo impide un trigger, también con la dueña de la tabla.

## Qué sale del sistema

- **Exportación final:** la tabla sale sin `maquina` ni `ruta`, con y sin los datos reservados. Llevan la marca `credencial`, que es la única que las deja afuera en los dos casos; el manifiesto las lista en `excluidos.credenciales`.
- **Auditoría:** `operacion.aviso/<id>` con `abrir`, `resolver` o `cerrar-a-mano`, el tipo y cómo se resolvió. Nunca la máquina, el disco ni la ruta: la cadena no se puede corregir.
- **Eventos:** ninguno, así no puede salir por un webhook.

## Permisos

Los fija [0001-avisos.sql](db/migraciones/0001-avisos.sql) y los comprueba [src/permisos.test.ts](src/permisos.test.ts) (ADR 0011 y 0018).

| Rol | Leer | Agregar | Cambiar |
| --- | --- | --- | --- |
| `crm_app` | Sí | No | Solo las columnas del cierre, y siempre a nombre de una persona |
| `crm_worker` | Sí | Sí, sin las columnas del cierre | La última revisión y el cierre, nunca a nombre de una persona |
| `crm_exportacion` | Sí | No | No |

Nadie borra ni vacía.
