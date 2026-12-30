---
id: T1-606
titulo: CI: el trabajo verificar tiene 35 minutos
etapa: 1
modulo: herramientas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Que el CI no corte `verificar` por tiempo. El límite era de 20 minutos y solo los tests con cobertura ya llevan hasta 18: se cortaban PR aprobadas y `desarrollo`, sin ningún test fallido.

## Criterio de aceptación

- `verificar` tiene `timeout-minutes: 35` en `.github/workflows/ci.yml`. Nada más del CI cambia: ni los pasos ni el límite de `e2e`.
- El CI de esta PR termina en verde.

## Notas

- `.github/` es un archivo de control: el cambio lo autorizó Lorenzo el 2026-12-29 y la PR la integra Lorenzo.
- No reemplaza acelerar los tests: esas tareas van en el próximo plan, una por módulo y sin quitar comprobaciones.

## Para la revisión final

- **Tema:** 10. Límites de uso
- **Prioridad:** media
- **Qué cambió:** el trabajo `verificar` del CI puede tardar 35 minutos en lugar de 20.
- **Por qué es sensible:** cambia un archivo de control. No quita ninguna comprobación.
- **Qué mirar:** ¿el CI sigue corriendo los mismos pasos, y cuánto tarda `verificar`?
- **Si está mal:** se vuelve al número anterior en otra PR. Ningún dato cambia.
