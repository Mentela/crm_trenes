---
id: T1-464
titulo: Datos de prueba: la carga suelta su candado antes de terminar
etapa: 1
modulo: apps/datos-de-prueba
estado: lista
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
