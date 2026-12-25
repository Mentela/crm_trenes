---
id: T1-459
titulo: Archivos: el MinIO de prueba prueba con otro puerto si se lo ganan
etapa: 1
modulo: plataforma/archivos
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

El CI falla de forma intermitente sin que el cambio tenga nada que ver. `levantarS3DePrueba` (`plataforma/archivos/src/pruebas.ts`) publica MinIO en un puerto que elige Docker (`127.0.0.1::9000`). Entre que Docker lo elige y lo abre, lo puede tomar otro proceso. `docker run` termina con `failed to bind host port …: address already in use` y no corre ningún test de ese archivo. Pasó en las PR #463 y #468.

## Criterio de aceptación

- Si `docker run` falla porque el puerto está en uso, se vuelve a pedir otro, hasta cinco veces. Si la quinta también falla, sale el error de Docker.
- Cualquier otro error de Docker falla en el primer intento, como hasta ahora.
- Tests con un `docker` que falla los primeros `run` y después llama al de verdad.
- Ningún test se quita, se saltea ni se repite por su cuenta: solo se reintenta levantar el contenedor. `pnpm verificar` en verde.

## Fuentes

- Registro del CI de la PR #468 (corrida 51693253486): dos archivos sin arrancar y 7121 tests en verde.

## Notas

- **Sensible:** `plataforma/archivos` guarda evidencias y es zona marcada, aunque cambia solo el ayudante de los tests. Prioridad media.
- No espera al cierre de etapa porque frena el CI de las demás PR.
- Hecha el 2026-12-25 por el orquestador. No espera al cierre de etapa porque frena el CI de las demás PR.
- **Tests:** los del reintento y del límite de cinco se vieron en rojo antes del cambio. El de «otro error no reintenta» ya pasaba: cuida que siga así.
- Se comprobó con Docker y un puerto de 127.0.0.1 ocupado a propósito: con `--rm`, el `run` que falla no deja el contenedor creado, así que reintentar no junta restos.
- El `docker` falso de los tests es un script de `sh`: corren en Linux y macOS, no en Windows, igual que los de `limpieza.test.ts`.
- Solo cambia el entorno de pruebas. El almacén que usa la aplicación no se toca.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** media
- **Qué cambió:** el MinIO que levantan los tests prueba con otro puerto, hasta cinco veces, si otro proceso le ganó el que eligió Docker.
- **Por qué es sensible:** `plataforma/archivos` guarda evidencias y es zona marcada, aunque el cambio está solo en el ayudante de los tests.
- **Qué mirar:** que `correrEnUnPuertoLibre` reintente solo con `address already in use`, y que el almacén (`s3.ts`, `almacen.ts`) no haya cambiado.
- **Si está mal:** un problema real de Docker se vería recién después de cinco intentos, o el CI seguiría fallando por el puerto. No afecta los archivos guardados.
