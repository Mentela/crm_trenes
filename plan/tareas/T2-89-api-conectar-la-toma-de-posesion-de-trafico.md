---
id: T2-89
titulo: API: conectar la toma de posesión de tráfico y exigir un recurso por colección
etapa: 2
modulo: apps/api
estado: lista
depende: [T2-87, T2-05, T2-88]
requisitos: [REQ-TRA-001, REQ-STC-002]
requiere_humano: true
---

## Objetivo

Las rutas de tráfico de T2-87, T2-05 y T2-88 no se montan hasta que la API les pase el puerto `leerActaConfirmada`. Al montarlas, dos tests que hoy esperan una sola colección tienen que comprobar todas.

## Criterio de aceptación

- `registro.ts` le pasa a tráfico el puerto que ya está armado para bienes. Las rutas quedan montadas y responden por la API compuesta, atendidas con `crm_app` (tests).
- **`composicion.test.ts` comprueba más que hoy.** Cada colección (el primer tramo después de `/trafico` o `/stc`) tiene un solo recurso y dos colecciones no comparten recurso; `avisos-de-comunicacion` va como excepción nombrada, y las rutas de hoy conservan su recurso exacto. La acción sale del método: GET y HEAD leen, el resto escribe.
- Test de que el control sirve: una ruta con el recurso de otra colección lo hace fallar. La nota explica por qué no es un assert aflojado.
- `modoDegradadoPorLaRed.test.ts` cubre las colecciones nuevas, cada una con un recurso real que el modo degradado corta.
- Una tarea de tráfico que agregue una colección no debería tener que tocar `apps/api`. **Propuesta, a confirmar con la sesión de revisión antes de escribir código:** el módulo declara sus colecciones con su recurso en `contratos` y prueba ahí que cada una con escrituras por id tenga su GET por id con `linea`; los dos tests de la API recorren esa lista y fallan si una ruta no figura.
- `pnpm verificar` en verde.

## Fuentes

- ADR 0009 §2 y 0019; contrato 7.7.2

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 11 (Asserts cambiados en tests existentes).
- Pedida por la sesión de revisión, 2026-12-30, por delegación, al partir [T2-05](T2-05-trafico-circulaciones-y-toma-de-posesion.md).
