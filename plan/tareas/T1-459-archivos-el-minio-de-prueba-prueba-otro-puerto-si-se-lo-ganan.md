---
id: T1-459
titulo: Archivos: el MinIO de prueba prueba con otro puerto si se lo ganan
etapa: 1
modulo: plataforma/archivos
estado: lista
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
