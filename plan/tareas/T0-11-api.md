---
id: T0-11
titulo: API: configuración, logs, OpenAPI, errores y apagado
etapa: 0
modulo: apps/api
estado: lista
depende: [T0-02, T0-06]
requisitos: [REQ-PLA-010]
requiere_humano: false
---

## Objetivo

Completar `apps/api`: configuración validada con zod desde el entorno, logger pino con traceId por request, manejador de errores RFC 9457 con `@crm/nucleo`, plugin de identidad, OpenAPI generado de los esquemas de rutas en `/api/openapi.json`, `/salud` con chequeo de base y apagado prolijo.

## Criterio de aceptación

- REQ-PLA-010: `/salud` devuelve 503 si la base no responde
- REQ-PLA-010: al recibir SIGTERM termina los requests en curso antes de cerrar
- Arranca con error claro si falta una variable de entorno obligatoria
- `/api/openapi.json` válido e incluye las rutas registradas

## Fuentes

- C:/Users/loren/Proyectos/demo_trenes/api/src/server.ts y C:/Users/loren/Proyectos/demo_trenes/api/src/integraciones/openapi.ts

## Notas

- (sin notas)
