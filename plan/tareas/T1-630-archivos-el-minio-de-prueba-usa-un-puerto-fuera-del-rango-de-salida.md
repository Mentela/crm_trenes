---
id: T1-630
titulo: Archivos: el MinIO de prueba usa un puerto fuera del rango de salida
etapa: 1
modulo: plataforma/archivos
estado: lista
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
