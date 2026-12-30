---
id: T1-630
titulo: Archivos: el MinIO de prueba usa un puerto fuera del rango de salida
etapa: 1
modulo: plataforma/archivos
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

En la PR #610 un archivo de tests no arrancó: Docker no consiguió puerto para MinIO («address already in use»), aun con los cinco intentos y las esperas de [T1-542](T1-542-archivos-el-minio-de-prueba-espera-antes-de-probar-otro-puerto.md). Docker elige el puerto dentro del mismo rango que usan las conexiones salientes, y otra suite se lo puede ganar. El puerto tiene que salir de afuera de ese rango.

## Criterio de aceptación

- `correrEnUnPuertoLibre` (`plataforma/archivos/src/pruebas.ts`) elige el puerto por debajo del rango de salida. El rango se lee del sistema, en `/proc/sys/net/ipv4/ip_local_port_range`. Donde ese archivo no existe, como en Windows, usa un valor por defecto. Con test de los dos casos.
- No usa los puertos fijos del repo: los de `docker-compose.yml`, el de la API y los de la web, también los de sus e2e. Con test.
- Lo elige al azar dentro del rango y el reintento prueba otro, para que dos corridas a la vez no elijan siempre el mismo.
- Un test con el puerto elegido ya ocupado: prueba con otro y MinIO arranca.
- El tope de intentos sigue. Solo reintenta ante «address already in use»; cualquier otro error sale enseguida, tal cual.
- Tests vistos en rojo antes. Ningún assert existente se afloja. `pnpm verificar` en verde.
- Si hay que tocar `docker-compose.yml`, `infra/` o un `vitest.config.*`, se frena y lo decide Lorenzo.

## Fuentes

- `docs/automatizacion.md` (el CI en verde es condición para integrar).

## Notas

- Prioridad media. No es sensible por su contenido: es un ayudante de tests y no cambia nada del producto. Como toca `plataforma/`, la PR lleva igual la sección «Para la revisión final», como la de T1-542.
- T1-542 descartó elegir el puerto en el ayudante porque dos suites a la vez podían pedir el mismo. Por eso acá va al azar y el reintento cambia de puerto.
- Pedida por la sesión de revisión, 2026-12-30.
- **Sensible por la ruta** (`plataforma/`), aunque cambia solo el ayudante de los tests.

### Qué se hizo

- `plataforma/archivos/src/puertos.ts`, nuevo: lee el comienzo del rango de salida y sortea un puerto entre 11000 y el anterior a ese comienzo (en Linux, 32767). Donde el archivo del rango no existe o no se entiende, usa 32768.
- El mínimo de 11000 deja afuera los puertos fijos del repo, que hoy llegan a 9001, y los que `fetch` rechaza por «bad port», que terminan en 10080. El test lee los fijos de `docker-compose.yml`, la configuración de la API, la de Vite y la de Playwright: si alguien fija uno más alto, falla.
- `correrEnUnPuertoLibre` pide ese puerto y en cada reintento sortea otro que no haya probado. Siguen siendo cinco intentos, las mismas esperas y solo ante «address already in use».
- **Antes de pedírselo a Docker mira si el puerto está libre.** Con un puerto elegido por el ayudante aparece un caso que antes no existía: si lo tiene otro contenedor, Docker 29 responde «port is already allocated», y la tarea pide no reintentar otros errores. Se comprobó con Docker real, sin MinIO: con el puerto tomado por otro contenedor, el ayudante elige el siguiente.
- Si el rango de salida empieza tan abajo que quedan menos de 100 puertos, lo elige Docker, como antes.

### Tests

- Ocho nuevos en `puertos.test.ts`, con un `docker` falso. Seis se vieron en rojo contra un esqueleto sin la elección. El de los puertos fijos se vio en rojo bajando el mínimo a 1024. El del rango sin lugar cuida lo que ya hacía, y pasaba antes.
- Uno nuevo en `pruebas.test.ts` con MinIO real: el puerto elegido está ocupado, prueba con otro y MinIO arranca. Ningún assert existente cambió.
- **Queda para el CI:** ese test y los seis de `pruebas.test.ts`, `limpieza.test.ts` y `exportaciones.test.ts` que ya fallaban en la máquina local. Cinco de ellos y el nuevo necesitan la imagen de MinIO, que ahí no se puede descargar; el de `exportaciones.test.ts` falla contra el MinIO local compartido.

### Límites

- Si dos corridas sortean el mismo puerto y las dos lo ven libre antes de que Docker lo abra, la segunda falla con «port is already allocated» y no reintenta. Hace falta que coincidan en uno de unos 21.700 puertos y en ese instante.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** media
- **Qué cambió:** el MinIO que levantan los tests usa un puerto al azar por debajo del rango de las conexiones salientes, en vez del que elige Docker dentro de ese rango.
- **Por qué es sensible:** `plataforma/archivos` guarda evidencias y es zona marcada, aunque el cambio está solo en el ayudante de los tests.
- **Qué mirar:** que `correrEnUnPuertoLibre` siga reintentando solo con `address already in use` y cinco veces, que el puerto no pueda ser uno fijo del repo, y que el almacén (`s3.ts`, `almacen.ts`) no haya cambiado.
- **Si está mal:** el CI volvería a fallar a veces por el puerto, sin relación con el cambio que se prueba. No afecta los archivos guardados.
