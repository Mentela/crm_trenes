---
id: T1-189
titulo: Sucesos: la exportación general del módulo con límite de tamaño o de concurrencia, además de no-store
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-75]
requisitos: [REQ-SUC-016]
requiere_humano: true
---

## Objetivo

Bajo de la revisión de la PR #199 (T1-75), punto 5: `GET /sucesos/exportacion` arma el paquete del módulo completo en una carpeta temporal y lo devuelve. La rama ya responde con `cache-control: no-store` (`modulos/sucesos/src/http/exportacion.ts`, `origin/tarea/T1-75`), pero no tiene tope de tamaño ni de pedidos simultáneos: unas pocas llamadas a la vez pueden llenar el disco temporal o la memoria de la API.

## Criterio de aceptación

- `GET /sucesos/exportacion` tiene un límite explícito y configurable de tamaño del paquete, de exportaciones en curso a la vez, o los dos. Al superarlo responde con un error del catálogo (`plataforma/nucleo/src/errores.ts`), por ejemplo 413 o 429 con `retry-after`, sin dejar archivos temporales.
- Sigue respondiendo `cache-control: no-store`.
- Tests con REQ-SUC-016 en el título: superar el límite da el error y no deja la carpeta temporal; dentro del límite, la exportación sale igual que antes. Ningún test existente se afloja.

## Fuentes

- Revisión de la PR #199 (T1-75), punto 5, 2026-12-01, aplicada por delegación de Lorenzo (`plan/decisiones.md`).
- REQ-SUC-016 (técnico 8.4.1.1; contrato 7.6.5.2 y 24.3.3); estándar de API de delta4c-dev (límites y errores).

## Notas

- Creada por T1-186 (2026-12-01). Humana porque depende de T1-75 (humana, PR #199 abierta) y la ruta existe solo en esa rama: una automática no puede depender de una humana pendiente (T0-30 inst. 9, ADR 0012).
- Si la rama de T1-75 ya resuelve el límite, esta tarea se cierra sin cambios.
