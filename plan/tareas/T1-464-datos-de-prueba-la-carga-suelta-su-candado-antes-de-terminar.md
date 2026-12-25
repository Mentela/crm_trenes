---
id: T1-464
titulo: Datos de prueba: la carga suelta su candado antes de terminar
etapa: 1
modulo: apps/datos-de-prueba
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

La carga retiene un candado de sesión para que no corran dos a la vez. `soltar()` (`src/base.ts`) cierra esa conexión sin esperar a que la base la termine, y `pool.end()` tampoco la espera. Una carga que empieza enseguida puede encontrarlo tomado y negarse con «hay otra carga en curso sobre esta base», cuando no hay ninguna. En una prueba con la base local, 59 de 200 veces el candado seguía tomado al terminar; soltándolo antes de cerrar, ninguna. Hace fallar el CI de vez en cuando.

## Criterio de aceptación

- `soltar()` cierra primero las conexiones de la carga y después suelta los dos candados en la base, antes de cerrar la conexión que los retiene. Cuando termina, otra conexión los puede tomar.
- Espera la respuesta de la base, también cuando la carga falla a mitad de camino. Si soltarlos falla o la conexión ya se cayó, se avisa sin tapar el error que cortó la carga, y la conexión se cierra igual.
- Una segunda carga con la primera todavía en curso se sigue negando sin escribir nada.
- Un test mira los candados desde otra conexión ya abierta apenas termina `soltar()`, varias veces, y se ve en rojo antes del cambio.
- Los tests existentes no cambian. `pnpm verificar` en verde.

## Fuentes

- Registro del CI de la PR #454 (corrida 51697431967): `cargarConRed.test.ts:660`, un test en rojo y 7336 en verde.

## Notas

- **Sensible:** ese candado evita que dos cargas a la vez dupliquen los datos. Es solo el entorno de pruebas. Prioridad media.
- No espera al cierre de etapa porque frena el CI de las demás PR.

### Qué se hizo

- `soltar()` cierra los dos pools de la carga, espera a que la base suelte los candados con `pg_advisory_unlock_all()` y recién entonces cierra la conexión que los retenía. Esa conexión no toma otros candados. Vale igual si a la carga la negaron: no toca los de la otra, que son de otra sesión.
- Si soltarlos falla, sale un aviso por la consola (`console.warn`) y `soltar()` no lanza: se ve el error que cortó la carga. No va en `avisos` del resumen, que no existe cuando la carga falla.
- Seis tests nuevos en `base.test.ts`, sin cambiar los que había. Se vieron en rojo antes del cambio, en tres corridas: con 60 repeticiones, los candados seguían tomados entre 14 y 20 veces después de `soltar()`, y entre 20 y 24 cuando la carga fallaba. Quedaron en 30 repeticiones para no alargar el CI.
- Que «si soltarlos falla» avisa se prueba en la base real, quitando el permiso de ejecutar `pg_advisory_unlock_all()` en la base del test.

### Qué quedó sin cumplir o sin probar

- Los tests se corrieron solo en `apps/datos-de-prueba` (858 en verde), más lint, tipos, límites y trazabilidad de todo el repo. La corrida completa con cobertura queda para el CI.
- La revisión con subagentes no se hizo: esta sesión no tiene con qué lanzarlos. Quien implementó releyó el diff, que no la reemplaza.
- Si la red se corta sin que la conexión se dé por caída, `soltar()` espera la respuesta sin un tiempo límite, como el resto de las consultas de la carga.

## Para la revisión final

- **Tema:** 8. Identidad y permisos de la base (no entra en ninguno; es el más cercano, y no cambia ningún permiso)
- **Prioridad:** media
- **Qué cambió:** la carga de datos de prueba espera a que la base suelte su candado antes de darse por terminada. Antes cerraba la conexión sin esperar, y la carga siguiente a veces se negaba con «hay otra carga en curso» cuando no había ninguna.
- **Por qué es sensible:** ese candado evita que dos cargas a la vez dupliquen los datos. Es solo del entorno de pruebas: la carga no admite una base de producción.
- **Qué mirar:** ¿está bien que, si el candado no se puede soltar, la carga termine igual y solo lo avise en la consola?
- **Si está mal:** se cambia `soltar()` en `apps/datos-de-prueba/src/base.ts`. No hay datos que corregir en producción; una base de pruebas con datos duplicados se descarta y se carga una nueva.
