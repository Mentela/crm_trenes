---
id: T0-45
titulo: Archivos: el S3 de prueba queda listo recién cuando acepta pedidos firmados
etapa: 1
modulo: plataforma/archivos
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Que los tests que usan el MinIO de prueba (`levantarS3DePrueba`, de T0-18) no fallen de forma intermitente en CI. Hoy el MinIO se da por listo apenas `/minio/health/ready` responde 200. En un runner cargado, MinIO puede responder eso antes de terminar de cargar las credenciales del root, y el primer pedido firmado (`prepararBucket`, en el `beforeAll`) falla con `UnknownError` del SDK. Así fallan suites que no tienen relación con el cambio de la PR: `plataforma/archivos/src/almacen.test.ts` y `modulos/ambiente/src/http/lineaDeBase.test.ts` cayeron en la PR #75 (T1-04, que solo toca `modulos/red-ferroviaria`), en el intento 1 y en el reintento.

## Criterio de aceptación

- `levantarS3DePrueba` devuelve el S3 recién cuando el chequeo de salud da 200 **y** un pedido firmado con sus credenciales (`ListBuckets`) responde sin error. Mientras no pase, sigue esperando hasta `esperaMs`; si se agota, borra el contenedor y falla como antes.
- Test: apenas vuelve `levantarS3DePrueba`, un `ListBuckets` con sus credenciales (sin reintentos del SDK) responde 200.
- Los tests existentes de `@crm/archivos` siguen en verde.

## Fuentes

- T0-18 (S3 de prueba sin MinIO a mano); ADR 0002 y 0006 (integración contra el servicio real).

## Notas

- Creada por la sesión principal el 2026-11-27, al ver el CI de la PR #75 caer dos veces en suites de S3 que la PR no toca.
- Hecho: `listo()` en `plataforma/archivos/src/pruebas.ts` suma un `ListBuckets` firmado (con `maxAttempts: 1`, para que el reintento sea el del bucle de espera y no el del SDK). Test nuevo en `pruebas.test.ts`.
