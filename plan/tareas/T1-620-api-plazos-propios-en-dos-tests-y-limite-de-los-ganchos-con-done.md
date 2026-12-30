---
id: T1-620
titulo: API: plazos propios en dos tests y límite de los ganchos con done
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-593]
requisitos: []
requiere_humano: false
---

## Objetivo

Con la máquina cargada fallaron `fallasEnElLog.test.ts` y el 413 por partes de `topesAntesDeParsear.test.ts`. La causa del primero quedó sin comprobar. Además, un gancho `onSend` que llama a `done` dos veces deja un error sin atender.

## Criterio de aceptación

- Esas esperas tienen su propio plazo. Solo cambia cuánto espera el test: si el 413 mide que el corte llega a tiempo, se sigue comprobando.
- Si el primero vuelve a fallar, el test guarda el error completo.
- El límite de `onSend` con `done` está escrito donde lo ve quien agrega un gancho y, si es simple, un control rechaza los que usan `done`.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Notas

- No es sensible. Prioridad media.
- Decidida por la sesión de revisión en la PR #610, 2026-12-29, por delegación.

### La causa (2026-12-30)

- **Reproducida la falla de `fallasEnElLog.test.ts`:** siempre el mismo test, «una conexión ociosa del pool que se corta», por el minuto por test de `vitest.config.ts` (`Test timed out in 60000ms`). Crea su propia base y la API le aplica todas las migraciones del monorepo: tarda 2 s con la máquina libre. Son unas 1500 vueltas al bucle de eventos, y con la máquina cargada cada una espera.
- **Cómo:** con 100 procesos ocupando el mismo núcleo (con 60 pasó, en 44 s), y aparte ocupando 400 ms por vuelta el proceso que corre los tests. No queda colgado: ocupándolo 25 ms por vuelta tarda 13 s, y 100 ms, 154 s.
- **Límite:** el error de la falla original no se guardó. Esta es la única falla que apareció al cargar la máquina, pero no se puede afirmar que sea la misma. Las esperas del log, de 1 s cada una, no fallaron en ninguna prueba.
- **El 413 por partes** falla por el mismo minuto: hay que mandar más de 10 MiB por el mismo proceso que los recibe. Con 500 ms por vuelta fallaba; con el plazo nuevo da el 413 en 137 s.

### Qué se hizo

- **`fallasEnElLog.test.ts`:** 4 minutos para ese test y 15 s para las cinco esperas de `vi.waitFor`, que tenían 1 s.
- **Si un test de ese archivo falla,** su error completo y lo que escribió la API, con la hora de cada línea, quedan en un archivo de la carpeta temporal y en la salida. Se vio funcionar con las fallas provocadas.
- **`topesAntesDeParsear.test.ts`:** 4 minutos para el 413 por partes y para preparar la base, que tenía 1 y también falló con carga.
- **El 413 sigue comprobando el corte.** El cuerpo no termina nunca, así que sin el corte no hay respuesta. Con más de un minuto, la API podría cerrar la conexión por su plazo sin datos (60 s) y tapar un cierre que falta: en ese test los plazos de la API vencen después que el test. Si el pedido que pasa el límite espera a que termine el cuerpo, el test falla.
- **No cambió ningún assert.**
- **Ganchos `onSend` con `done`:** el límite está en el encabezado de `respuestaFija.ts` y en `docs/arquitectura.md`, junto a la línea de T1-593. Se comprobó con Fastify: avisar dos veces que salió bien, o un error y después que salió bien, deja `ERR_HTTP_HEADERS_SENT` sin atender.
- **Sin control que los rechace, porque no es simple.** Fastify no avisa cuando se agrega un gancho: habría que reemplazar `addHook` y mirar aparte los de cada ruta. Contar los parámetros no ve un `(...args)`. Y rechazaría dos casos de `respuestaQueFalla.test.ts`, que usan `done` a propósito para probar que la API no se cierra. Hoy ningún gancho del repo, fuera de esos tests, lo usa.

### Límites

- Con la máquina muchísimo más cargada (400 ms por vuelta) el primero tampoco entra en 4 minutos. Ahí el log guardado dice que seguía aplicando las migraciones.
- Ese test pide `/salud`, que responde 503 si la base tarda más de 2 s. Es el plazo del producto y no se tocó; si falla por eso, queda guardado.
- Si falla la limpieza de un test, los siguientes de `fallasEnElLog.test.ts` fallan en cadena. Es anterior: hay que mirar la primera falla.
- Si falla el test del 413 por partes, la limpieza del archivo también se pasa de sus 2 minutos y deja una base de prueba sin borrar. No da un falso verde. Lo encontró la revisión de la PR #640; sumado el 2026-12-30 por [T2-106](T2-106-plan-seguimientos-de-las-pr-625-637-639-y-640.md), sin tarea nueva.

### Verificación

- En verde: `pnpm lint`, `pnpm limites`, `pnpm trazabilidad`, los tipos de `apps/api` y Vitest sobre `apps/api` y `apps/worker`. `pnpm verificar` entero queda para el CI.
