---
id: T0-11
titulo: API: configuración, logs, OpenAPI, errores y apagado
etapa: 0
modulo: apps/api
estado: hecha
depende: [T0-02, T0-03, T0-06]
requisitos: [REQ-PLA-010, REQ-PLA-006]
requiere_humano: false
---

## Objetivo

Completar `apps/api`: configuración validada con zod desde el entorno, logger pino con traceId por request, manejador de errores RFC 9457 con `@crm/nucleo`, plugin de identidad, OpenAPI generado de los esquemas de rutas en `/api/openapi.json`, `/salud` con chequeo de base y apagado prolijo.

## Criterio de aceptación

- REQ-PLA-010: `/salud` devuelve 503 si la base no responde
- REQ-PLA-010: al recibir SIGTERM termina los requests en curso antes de cerrar
- Arranca con error claro si falta una variable de entorno obligatoria
- `/api/openapi.json` válido e incluye las rutas registradas
- REQ-PLA-006: la API registra el plugin de `@crm/identidad`; una ruta sin `config.permiso` impide arrancar (test de arranque, no solo del paquete)
- REQ-PLA-006: `auditarConsulta` queda conectado a `@crm/auditoria`: cada consulta de un usuario CNRT deja un registro en la cadena (test de integración contra la base)
- Al cerrar estos dos criterios, REQ-PLA-006 pasa a `Estado: hecho`

## Fuentes

- C:/Users/loren/Proyectos/demo_trenes/api/src/server.ts y C:/Users/loren/Proyectos/demo_trenes/api/src/integraciones/openapi.ts

## Notas

### Plan (variante autónoma: este archivo es la spec)

1. Configuración con zod (`configuracion.ts`): DATABASE_URL, OIDC_EMISOR y OIDC_AUDIENCIA obligatorias en producción (defaults de desarrollo fuera de ella, como el worker), PUERTO_API, HOST_API, API_APAGADO_MS y LOG_LEVEL. Error con todas las variables juntas y sin valores.
2. Logs (`log.ts`): pino con `proceso: "api"`, URL sin query string, sin encabezados. `traceId` generado por la API (UUID) en cada línea, en `x-trace-id` y en cada problem+json.
3. App (`app.ts`): errores RFC 9457 (lo de T0-01), `@fastify/swagger` antes que todo, plugin de `@crm/identidad` con `auditarConsulta` conectado a `@crm/auditoria` (`auditoria.ts`), `/salud`, `/api/openapi.json` y los plugins de `registro.ts`.
4. `/salud` hace `select 1` con tope; si la base falla o no contesta, 503 problem+json (`base-sin-respuesta`).
5. Arranque (`arranque.ts`): pool, verificador del realm, `app.ready()` (una ruta sin permiso falla antes de tocar la base), migraciones del monorepo (lock del migrador, igual que el worker), escucha.
6. Apagado (`apagado.ts`): SIGTERM/SIGINT → `app.close()` espera los requests en curso y recién después cierra el pool (onClose); tope `API_APAGADO_MS`, al vencer corta conexiones y sale con 1; segunda señal sale con 1.
7. Tests (integración contra PostgreSQL real): configuración, salud (base que rechaza y base colgada), logs/traceId, OpenAPI validado con `@apidevtools/swagger-parser`, identidad + auditoría de la CNRT, apagado con servidor real y request en curso, y arranque del proceso real (`servidor.ts`) y de `iniciarApi`.

### Qué se hizo

- Todo lo del plan. `pnpm verificar` en verde (59 archivos, 587 tests; trazabilidad ok).
- Dependencias nuevas de `apps/api`: `zod`, `@fastify/swagger`, `pino`, `@crm/identidad`, `@crm/auditoria`, `@crm/db` y, para tests, `@apidevtools/swagger-parser`. El lockfile solo agrega entradas.
- `salud.test.ts` (de T0-01): `crearApp` ahora exige la base y el verificador, y toda ruta declara `config.permiso` (REQ-PLA-006, que esta tarea cierra). Por eso sus rutas de prueba llevan `config: { permiso: "publico" }` y la app se arma con una base efímera; ninguna aserción cambió.
- REQ-PLA-006 pasa a `hecho`. REQ-PLA-010 queda `en-curso`: salud y apagado tienen test, pero su criterio también pide el procedimiento de contingencia documentado, que no es de `apps/api`.
- Con la base sana, `/salud` responde 200 `{ estado: "ok" }`, el mismo contrato de T0-01; si falla, el detalle va al log con el traceId y el cliente solo ve el problem+json.
- Revisión: en esta corrida no había herramienta para lanzar revisores en contexto limpio; se revisó el diff en la misma sesión (correctitud, permisos, datos en logs y auditoría) y se ajustó el chequeo de salud. Conviene la revisión independiente en la PR.

### Pendientes para otras tareas (fuera de `apps/api`)

- `.env.example` (raíz, archivo de control): documentar `HOST_API`, `API_APAGADO_MS` y `LOG_LEVEL`.
- `instalarApagado` quedó igual en `apps/worker` y `apps/api`; si aparece un tercer proceso, conviene moverlo a `plataforma/`.
- El 503 que da Fastify a un request que llega por una conexión abierta durante el apagado (`return503OnClosing`) no es problem+json.
- Procedimiento de contingencia sin sistema (REQ-PLA-010, técnico 9.2.2): documento aparte.
- Las señales se instalan cuando la API ya escucha; un SIGTERM durante las migraciones corta el proceso sin apagado prolijo (el migrador es transaccional).
