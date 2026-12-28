---
id: T1-542
titulo: Archivos: el MinIO de prueba espera antes de probar otro puerto
etapa: 1
modulo: plataforma/archivos
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

`correrEnUnPuertoLibre` (`plataforma/archivos/src/pruebas.ts`) reintenta cinco veces cuando el puerto que eligió Docker está ocupado, pero sin esperar entre un intento y otro. En la PR #543 los cinco se agotaron en unos dos segundos y el CI quedó en rojo por algo ajeno al cambio (corrida 52326078290: 1 archivo de 622).

## Criterio de aceptación

- Entre un intento y otro espera un poco más cada vez, o elige un puerto fuera del rango que usan las conexiones salientes. El tope de intentos sigue, y el tiempo total entra en el plazo de los `beforeAll` que lo llaman.
- Solo reintenta ante «address already in use». Cualquier otro error sale enseguida, tal cual.
- Los tests que ya existen siguen iguales; se suma uno de la espera, sin tardar de verdad. `pnpm verificar` en verde.

## Fuentes

- `docs/automatizacion.md` (el CI en verde es condición para integrar).

## Notas

- Prioridad baja. No cambia nada del producto: es un ayudante de tests.
- Acordada con la sesión de revisión, 2026-12-28.
- **Sensible, prioridad baja:** por la ruta (`plataforma/`), aunque cambia solo el ayudante de los tests. La marca se corrigió al hacerla.

### Qué se hizo

- Con el puerto ocupado espera 0,5, 1, 2 y 4 segundos antes de cada nuevo intento. Siguen siendo cinco intentos y son 7,5 segundos de espera en total. El `beforeAll` más corto que levanta MinIO tiene 60 segundos (`apps/api/src/actaDeLaRedEnBienes.test.ts`); los demás, 120 o más.
- Se eligió esperar y no fijar un puerto fuera del rango de las conexiones salientes: con un puerto elegido por el ayudante, dos suites a la vez podrían pedir el mismo.
- Cualquier otro error de Docker sale enseguida, también si aparece después de un puerto ocupado.
- La espera se inyecta con la opción `esperar`, solo para los tests del ayudante.
- **Tests:** dos nuevos, vistos en rojo: las esperas pedidas, y el otro error después de un puerto ocupado. En «si el puerto sigue ocupado cinco veces, falla con el error de Docker» se pasa una espera que no tarda; sus asserts son los mismos (el mensaje de Docker y cinco corridas). Los demás tests no cambiaron.

### Límites

- Si los puertos siguen ocupados más de 7,5 segundos, el CI vuelve a fallar con el error de Docker.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** baja
- **Qué cambió:** el MinIO que levantan los tests espera un poco más cada vez (7,5 segundos en total) antes de probar otro puerto, cuando otro proceso le ganó el que eligió Docker.
- **Por qué es sensible:** `plataforma/archivos` guarda evidencias y es zona marcada, aunque el cambio está solo en el ayudante de los tests.
- **Qué mirar:** que `correrEnUnPuertoLibre` espere y reintente solo con `address already in use`, y que el almacén (`s3.ts`, `almacen.ts`) no haya cambiado.
- **Si está mal:** el CI seguiría fallando a veces por el puerto, o tardaría unos segundos más en mostrarlo. No afecta los archivos guardados.
