---
id: T1-311
titulo: Bienes: la subida del PDF de la constatación se corta con su plazo, sin reintentos del cliente S3 después de responder
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-252, T1-307, T1-309, T1-363]
requisitos: [REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Ítem fuera de módulo de la revisión de la PR #314 (T1-252), sesión de revisión del 2026-12-15 (ítem c, «maxAttempts del cliente S3 dentro del candado»). `subirPdf` (`modulos/bienes/src/aplicacion/evidencias.ts`, en `origin/tarea/T1-252`) deja de esperar al almacén a los `PLAZO_DE_SUBIDA_MS` (15 s) con un `Promise.race`, pero no corta la subida: el `PutObject` en curso y los reintentos del cliente (`maxAttempts: 3` en `crearClienteS3`, `plataforma/archivos/src/almacen.ts`) siguen solos y pueden escribir el objeto en COMPLIANCE después de que el pedido respondió 504. [T1-309](T1-309-archivos-cota-de-paginas-de-las-anclas-nosuchbucket-al-publicar-y-senal-por-llamada-en-subir.md) agrega a `Almacen.subir` una señal por llamada que corta el pedido y sus reintentos (ahí está por qué la decisión va en `plataforma/archivos` y no en un `maxAttempts` por llamada); esta tarea la usa.

## Criterio de aceptación

- `subirPdf` pasa a `almacen.subir` una señal que vence con el plazo de la subida (`AbortSignal.timeout(plazoMs)` o un `AbortController` que aborta el mismo temporizador que hoy resuelve el `Promise.race`): al vencer, la subida y sus reintentos se cortan. El pedido sigue respondiendo 504 `subida-sin-respuesta` y anotando la subida sin confirmar en `subidos` (el objeto pudo quedar escrito si el `PutObject` ya llegó), como hoy. Un aborto que el almacén lanza como error (y no como vencimiento) también se anota sin confirmar y da el mismo 504, no el 502 `archivo-no-subido`.
- Las demás llamadas a `subirPdf` y a `almacen.subir` del módulo que corren dentro de un candado o una transacción (la constancia de envío de `comunicarHuellaDeLaConstatacion`; las que la tarea encuentre) pasan la misma señal; las que no, se listan en la PR con el motivo.
- Tests con `REQ-BIE-007` en el título, con el doble del almacén de `src/http/constatacionDelReclamo.test.ts`: el doble recibe la señal en cada subida; con un doble que no responde, al vencer `subidaMs` la señal está abortada, el pedido responde 504 y el intento queda auditado como subida sin confirmar; con un doble que rechaza con el error de aborto, el mismo 504. El test existente «REQ-BIE-007: si el almacén no responde a tiempo, el pedido deja de esperar con 504 y suelta el reclamo, y el intento se audita como subida sin confirmar» sigue pasando sin cambios.
- Nada cambia fuera de `modulos/bienes`. Ningún test existente se afloja. `pnpm verificar` pasa.

## Fuentes

- Mensaje de la sesión de revisión del 2026-12-15 sobre las PR #314 a #316 (ítem c).
- REQ-BIE-007; contrato 9.6.7; ADR 0015 y [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md).
- `origin/tarea/T1-252` (`17cac1c`): `modulos/bienes/src/aplicacion/evidencias.ts` (`subirPdf`, `PLAZO_DE_SUBIDA_MS`, `ArchivoAnotado`), `src/aplicacion/constatacionDelReclamo.ts` (`adjuntarActaDeConstatacion`, `comunicarHuellaDeLaConstatacion`) y `src/http/constatacionDelReclamo.test.ts`. `origin/desarrollo` (`05e0220`): `plataforma/archivos/src/almacen.ts` (`crearClienteS3`, `Almacen.subir`).

## Notas

- Creada el 2026-12-15 por [T1-306](T1-306-plan-seguimientos-de-las-pr-314-a-316.md).
- **Humana:** toca lo que entra en COMPLIANCE de un acta con efecto legal (contrato 9.6.7) y depende de T1-252, T1-307 y T1-309, humanas.
- Depende de [T1-307](T1-307-bienes-la-edicion-del-reclamo-autoriza-antes-del-candado-y-las-esperas-de-la-constatacion-tienen-tope.md) porque las dos cambian `subirPdf` y `ArchivoAnotado` (la huella del almacén en el intento); va después para no pisarse.

- **Dependencia (2026-12-18):** suma T1-363, la tarea que se quedó con el bajo 4 de T1-307 (`subirPdf` y `ArchivoAnotado`), al partirse T1-307 en la PR #395. Cargado por [T1-361](T1-361-plan-decisiones-de-la-384-y-la-391-y-adr-de-la-clave-de-idempotencia.md).
